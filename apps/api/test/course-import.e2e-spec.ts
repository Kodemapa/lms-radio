import { type CanActivate, type ExecutionContext, type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type CourseImport } from '@obgyn/types';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { type AddressInfo } from 'node:net';
import request from 'supertest';
import { AuditService } from '../src/audit/audit.service';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { RolesGuard } from '../src/auth/roles.guard';
import { CourseImportController, useCourseImportBodyLimit } from '../src/authoring/course-import.controller';
import { CourseImportService } from '../src/authoring/course-import.service';
import { RemoteImageFetcher } from '../src/authoring/remote-image';
import { PrismaService } from '../src/prisma/prisma.service';
import { StorageService } from '../src/storage/storage.service';

/**
 * Bulk course import against the local Postgres (DATABASE_URL in apps/api/.env).
 * Everything this suite creates carries a run-specific prefix and is deleted afterwards.
 */
const RUN = `imp${Date.now().toString(36)}`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

/** Real URL and file-type checks; only the network is replaced with canned answers. */
class OfflineImages extends RemoteImageFetcher {
  static pages = new Map<string, Buffer>();
  protected override async resolve() {
    return { address: '13.232.1.1', family: 4 as const };
  }
  protected override async download(url: URL) {
    const body = OfflineImages.pages.get(url.href);
    if (!body) throw new Error('unexpected fetch');
    return body;
  }
}

describe('POST /instructor/courses/import (e2e, database)', () => {
  let app: INestApplication;
  const prisma = new PrismaService();
  const storage = { putBuffer: jest.fn().mockResolvedValue(undefined), remove: jest.fn().mockResolvedValue(undefined) };
  const users = {} as Record<'faculty' | 'other' | 'admin' | 'learner', { id: string; email: string; role: string }>;
  let actor: keyof typeof users = 'faculty';
  let categoryId = '';
  const fakeAuth: CanActivate = {
    canActivate(context: ExecutionContext) {
      const u = users[actor];
      context.switchToHttp().getRequest().user = { userId: u.id, sessionId: 's', role: u.role };
      return true;
    },
  };
  const post = (body: unknown, dryRun = false) =>
    request(app.getHttpServer()).post(`/instructor/courses/import${dryRun ? '?dryRun=true' : ''}`).send(body as object);
  const coursesOf = (userId: string) => prisma.course.findMany({ where: { instructorId: userId } });

  beforeAll(async () => {
    for (const role of ['faculty', 'other', 'admin', 'learner'] as const) {
      const email = `${RUN}-${role}@example.test`;
      const dbRole = role === 'admin' ? 'ADMIN' : role === 'learner' ? 'LEARNER' : 'FACULTY';
      const user = await prisma.user.create({ data: { email, displayName: `${RUN} ${role}`, role: dbRole } });
      users[role] = { id: user.id, email, role: dbRole };
    }
    const category = await prisma.category.create({ data: { slug: `${RUN}-fetal-medicine`, name: `${RUN} Fetal Medicine` } });
    categoryId = category.id;

    const moduleRef = await Test.createTestingModule({
      controllers: [CourseImportController],
      providers: [
        CourseImportService,
        AuditService,
        RolesGuard,
        { provide: PrismaService, useValue: prisma },
        { provide: StorageService, useValue: storage },
        { provide: RemoteImageFetcher, useClass: OfflineImages },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(fakeAuth)
      .compile();
    app = moduleRef.createNestApplication();
    useCourseImportBodyLimit(app);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    const ids = Object.values(users).map((u) => u.id);
    await prisma.course.deleteMany({ where: { instructorId: { in: ids } } });
    await prisma.mediaAsset.deleteMany({ where: { ownerId: { in: ids } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await app?.close();
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    actor = 'faculty';
    jest.clearAllMocks();
    OfflineImages.pages.clear();
    await prisma.course.deleteMany({ where: { instructorId: { in: Object.values(users).map((u) => u.id) } } });
  });

  // ---- Payload builders (what parseCourseWorkbook produces) ----

  const lesson = (key: string, title: string, kind = 'VIDEO', row = 2) => ({
    key, row, title, description: null, kind, isPreview: false, skippable: false,
    passPercent: kind === 'QUIZ' ? 60 : null, instructions: null, points: null, submissionKinds: [],
  });
  const question = (text: string, quizLessonKey: string | null, row = 2) => ({
    row, quizLessonKey,
    question: { topic: 'First trimester', text, explanation: null, options: [{ text: 'Yes', isCorrect: true }, { text: 'No', isCorrect: false }] },
  });
  const course = (key: string, extra: Record<string, unknown> = {}) => ({
    key, row: 2, category: `${RUN}-fetal-medicine`, instructorEmail: null, thumbnailUrl: null,
    details: {
      title: `Fetal medicine ${key}`, shortDescription: 'First-trimester screening to anomaly scans.', description: '',
      level: 'INTERMEDIATE', language: 'en', tags: ['NT'], learnings: ['Measure NT'], requirements: [],
      sequentialAccess: false, metaTitle: null, metaDescription: null, metaKeywords: null,
    },
    pricing: { isFree: false, pricePaise: 2_500_000, discountPricePaise: null, certificateEnabled: true, certificateFeePaise: null },
    chapters: [
      { key: null, row: 2, title: 'First trimester', description: null, lessons: [lesson('l1', 'NT basics', 'VIDEO', 2), lesson('l2', 'CRL', 'PDF', 3)] },
      { key: 'ch-b', row: 4, title: 'Second trimester', description: null, lessons: [lesson('l3', 'Anomaly scan', 'VIDEO', 4), lesson('q1', 'Quiz', 'QUIZ', 5)] },
    ],
    questions: [question('Is NT measured at 11–14 weeks?', 'q1', 2), question('Is CRL in mm?', 'q1', 3), question('Bank only?', null, 4)],
    ...extra,
  });
  const payload = (...courses: ReturnType<typeof course>[]): CourseImport => ({ courses } as unknown as CourseImport);

  // ---- Tests ----

  it('creates DRAFT courses owned by the importing instructor, with curriculum and questions', async () => {
    const res = await post(payload(course('FM01'))).expect(200);
    expect(res.body).toMatchObject({
      dryRun: false,
      courses: [{
        key: 'fm01', action: 'created', ownerName: `${RUN} faculty`,
        chapters: { added: 2, updated: 0, removed: 0 }, lessons: { added: 4, updated: 0, removed: 0 }, questions: { added: 3, updated: 0, removed: 0 },
      }],
    });
    const [created] = await coursesOf(users.faculty.id);
    expect(created).toMatchObject({ id: res.body.courses[0].id, status: 'DRAFT', importKey: 'fm01', categoryId, pricePaise: 2_500_000, title: 'Fetal medicine FM01' });
    const chapters = await prisma.chapter.findMany({ where: { courseId: created!.id }, orderBy: { position: 'asc' }, include: { lessons: { orderBy: { position: 'asc' } } } });
    expect(chapters.map((c) => [c.title, c.importKey, c.lessons.map((l) => l.importKey)])).toEqual([
      ['First trimester', 'first trimester', ['l1', 'l2']],
      ['Second trimester', 'ch-b', ['l3', 'q1']],
    ]);
    const quiz = chapters[1]!.lessons[1]!;
    expect(await prisma.quizQuestion.count({ where: { lessonId: quiz.id, imported: true } })).toBe(2);
    expect(await prisma.bankQuestion.count({ where: { courseId: created!.id, imported: true } })).toBe(3);
    expect(await prisma.auditLog.count({ where: { actorId: users.faculty.id, action: 'course.imported', resourceId: created!.id } })).toBe(1);
  });

  it('lets only admins import for another instructor', async () => {
    const forOther = course('FM02', { instructorEmail: users.other.email });
    const denied = await post(payload(forOther)).expect(422);
    expect(denied.body.errors).toEqual([expect.objectContaining({ sheet: 'Courses', row: 2, column: 'instructor_email', message: expect.stringMatching(/Only admins/) })]);
    expect(await coursesOf(users.faculty.id)).toHaveLength(0);

    // Naming yourself is fine.
    await post(payload(course('FM03', { instructorEmail: users.faculty.email.toUpperCase() }))).expect(200);

    actor = 'admin';
    await post(payload(forOther)).expect(200);
    expect(await coursesOf(users.other.id)).toEqual([expect.objectContaining({ importKey: 'fm02', status: 'DRAFT' })]);
    const learner = await post(payload(course('FM04', { instructorEmail: users.learner.email }))).expect(422);
    expect(learner.body.errors[0].message).toMatch(/not an instructor/);
  });

  it('keeps learners out', async () => {
    actor = 'learner';
    await post(payload(course('FM01'))).expect(403);
  });

  it('rejects an unknown category and writes nothing', async () => {
    const res = await post(payload(course('FM01'), course('FM02', { category: 'no-such-category', row: 3 }))).expect(422);
    expect(res.body).toEqual({
      code: 'IMPORT_INVALID',
      errors: [expect.objectContaining({ sheet: 'Courses', row: 3, column: 'category', message: expect.stringMatching(/Unknown category/) })],
    });
    expect(await coursesOf(users.faculty.id)).toHaveLength(0);
  });

  it('writes nothing when a later check fails (thumbnail download) and removes stored images', async () => {
    OfflineImages.pages.set('https://img.example.com/ok.png', PNG);
    OfflineImages.pages.set('https://img.example.com/page', Buffer.from('<!doctype html><html></html>'));
    const res = await post(
      payload(course('FM01', { thumbnailUrl: 'https://img.example.com/ok.png' }), course('FM02', { row: 3, thumbnailUrl: 'https://img.example.com/page' })),
    ).expect(422);
    expect(res.body.errors).toEqual([expect.objectContaining({ row: 3, column: 'thumbnail_url', message: expect.stringMatching(/JPEG, PNG or WebP/) })]);
    expect(await coursesOf(users.faculty.id)).toHaveLength(0);
    expect(storage.putBuffer).toHaveBeenCalledTimes(1);
    expect(storage.remove).toHaveBeenCalledWith(storage.putBuffer.mock.calls[0][0]);
    expect(await prisma.mediaAsset.count({ where: { ownerId: users.faculty.id } })).toBe(0);
  });

  it('dry run reports the plan and writes nothing', async () => {
    const res = await post(payload(course('FM01', { thumbnailUrl: 'https://img.example.com/ok.png' })), true).expect(200);
    expect(res.body).toMatchObject({ dryRun: true, courses: [{ action: 'created', id: null, lessons: { added: 4 }, thumbnail: true }] });
    expect(await coursesOf(users.faculty.id)).toHaveLength(0);
    expect(storage.putBuffer).not.toHaveBeenCalled();

    await post(payload(course('FM01'))).expect(200);
    const again = await post(payload(course('FM01', { chapters: [course('x').chapters[0]], questions: [] })), true).expect(200);
    expect(again.body.courses[0]).toMatchObject({
      action: 'updated',
      lessons: { added: 0, updated: 2, removed: 2 },
      chapters: { added: 0, updated: 1, removed: 1 },
      questions: { added: 0, updated: 0, removed: 3 },
    });
    expect(await prisma.lesson.count({ where: { course: { instructorId: users.faculty.id }, deletedAt: { not: null } } })).toBe(0);
  });

  it('updates on re-upload, trashes what left the sheet and keeps hand-made content', async () => {
    const first = await post(payload(course('FM01'))).expect(200);
    const courseId: string = first.body.courses[0].id;
    const lessons = await prisma.lesson.findMany({ where: { courseId } });
    const byKey = (key: string) => lessons.find((l) => l.importKey === key)!;
    const firstChapter = byKey('l1').chapterId;

    // Made in the editor after the import:
    const asset = await prisma.mediaAsset.create({ data: { kind: 'VIDEO', status: 'READY', storageKey: `${RUN}/${randomUUID()}.mp4`, mimeType: 'video/mp4', ownerId: users.faculty.id } });
    await prisma.lesson.update({ where: { id: byKey('l1').id }, data: { mediaAssetId: asset.id } });
    const handLesson = await prisma.lesson.create({ data: { courseId, chapterId: firstChapter, position: 3, title: 'Hand-made lesson', kind: 'PDF' } });
    const handChapter = await prisma.chapter.create({ data: { courseId, position: 3, title: 'Hand-made chapter' } });
    await prisma.lesson.create({ data: { courseId, chapterId: handChapter.id, position: 1, title: 'In hand-made chapter', kind: 'VIDEO' } });
    const handQuestion = await prisma.bankQuestion.create({ data: { courseId, text: 'Hand-made question', options: [] } });

    // v2: l1 renamed, l2 and the whole second chapter dropped, new chapter with l4;
    // one question kept (by text), one new, one dropped.
    const v2 = course('FM01', {
      details: { ...course('FM01').details, title: 'Fetal medicine (2nd edition)' },
      chapters: [
        { key: null, row: 2, title: 'First trimester', description: 'Updated', lessons: [lesson('l1', 'NT basics, revised')] },
        { key: 'ch-c', row: 3, title: 'Doppler', description: null, lessons: [lesson('l4', 'Umbilical artery', 'VIDEO', 3), lesson('q2', 'Doppler quiz', 'QUIZ', 4)] },
      ],
      questions: [question('is NT measured at  11–14 weeks?', 'q2'), question('A new question', 'q2', 3)],
    });
    const res = await post(payload(v2)).expect(200);
    expect(res.body.courses[0]).toMatchObject({
      id: courseId,
      action: 'updated',
      chapters: { added: 1, updated: 1, removed: 1 },
      lessons: { added: 2, updated: 1, removed: 3 },
      questions: { added: 1, updated: 1, removed: 2 },
    });

    expect(await coursesOf(users.faculty.id)).toEqual([expect.objectContaining({ id: courseId, title: 'Fetal medicine (2nd edition)', status: 'DRAFT' })]);
    const after = await prisma.lesson.findMany({ where: { courseId } });
    const now = (key: string) => after.find((l) => l.importKey === key)!;
    expect(now('l1')).toMatchObject({ title: 'NT basics, revised', mediaAssetId: asset.id, deletedAt: null, position: 1 });
    for (const key of ['l2', 'l3', 'q1']) expect(now(key).deletedAt).not.toBeNull();
    const chapters = await prisma.chapter.findMany({ where: { courseId }, orderBy: { position: 'asc' } });
    expect(chapters.find((c) => c.importKey === 'ch-b')!.deletedAt).not.toBeNull();
    // Trashed together, so restoring the chapter brings its lessons back.
    expect(chapters.find((c) => c.importKey === 'ch-b')!.deletedAt).toEqual(now('l3').deletedAt);
    expect(chapters.filter((c) => !c.deletedAt).map((c) => [c.title, c.position])).toEqual([
      ['First trimester', 1],
      ['Doppler', 2],
      ['Hand-made chapter', 3],
    ]);
    // Hand-made content survives, and follows the imported lessons.
    expect(await prisma.lesson.findUniqueOrThrow({ where: { id: handLesson.id } })).toMatchObject({ deletedAt: null, position: 2 });
    expect(await prisma.lesson.count({ where: { chapterId: handChapter.id, deletedAt: null } })).toBe(1);
    expect(await prisma.bankQuestion.findUnique({ where: { id: handQuestion.id } })).not.toBeNull();
    const imported = await prisma.bankQuestion.findMany({ where: { courseId, imported: true }, orderBy: { text: 'asc' } });
    expect(imported.map((q) => q.text)).toEqual(['A new question', 'is NT measured at  11–14 weeks?']);
    expect(await prisma.quizQuestion.count({ where: { lessonId: now('q2').id, imported: true } })).toBe(2);
    expect(await prisma.quizQuestion.count({ where: { lesson: { courseId }, imported: true } })).toBe(2);

    // A trashed lesson that comes back is restored, with the same id.
    const v3 = { ...v2, chapters: [{ ...v2.chapters[0]!, lessons: [lesson('l1', 'NT basics, revised'), lesson('l2', 'CRL is back', 'PDF', 3)] }, v2.chapters[1]!] };
    const restored = await post(payload(v3)).expect(200);
    expect(restored.body.courses[0].lessons).toEqual({ added: 0, updated: 4, removed: 0 });
    expect(await prisma.lesson.findUniqueOrThrow({ where: { id: byKey('l2').id } })).toMatchObject({ deletedAt: null, title: 'CRL is back' });
  });

  it('refuses to update a course that is no longer a draft', async () => {
    await post(payload(course('FM01'))).expect(200);
    await prisma.course.updateMany({ where: { instructorId: users.faculty.id }, data: { status: 'IN_REVIEW' } });
    const res = await post(payload(course('FM01'))).expect(422);
    expect(res.body.errors).toEqual([expect.objectContaining({ column: 'course_key', message: expect.stringMatching(/in review/) })]);
  });

  it('stores an accepted thumbnail as a public image and rejects unsafe or non-image URLs', async () => {
    OfflineImages.pages.set('https://img.example.com/cover.png', PNG);
    const ok = await post(payload(course('FM01', { thumbnailUrl: 'https://img.example.com/cover.png' }))).expect(200);
    const created = await prisma.course.findUniqueOrThrow({ where: { id: ok.body.courses[0].id }, include: { thumbnail: true } });
    expect(created.thumbnail).toMatchObject({ kind: 'IMAGE', status: 'READY', mimeType: 'image/png', isPublic: true, originalName: 'cover.png', ownerId: users.faculty.id });
    expect(storage.putBuffer).toHaveBeenCalledWith(created.thumbnail!.storageKey, PNG, 'image/png');

    for (const [url, message] of [
      ['http://img.example.com/cover.png', /https/],
      ['https://169.254.169.254/latest/meta-data', /private/],
      ['https://localhost/cover.png', /private/],
    ] as const) {
      const res = await post(payload(course('FM09', { thumbnailUrl: url }))).expect(422);
      expect(res.body.errors).toEqual([expect.objectContaining({ column: 'thumbnail_url', message: expect.stringMatching(message) })]);
    }
  });

  it('blocks PC-PNDT terms and records the attempt', async () => {
    const bad = course('FM01', { questions: [question('Which scan shows the gender of the fetus?', null)] });
    const res = await post(payload(bad)).expect(422);
    expect(res.body.errors).toEqual([expect.objectContaining({ sheet: 'Questions', column: 'question', message: expect.stringMatching(/PC-PNDT/) })]);
    expect(await coursesOf(users.faculty.id)).toHaveLength(0);
    expect(await prisma.auditLog.count({ where: { actorId: users.faculty.id, action: 'compliance.pcpndt_blocked' } })).toBe(1);
  });

  it('accepts bodies above the 100 KB default but not above 8 MB', async () => {
    const big = course('FM01', { details: { ...course('FM01').details, description: 'x'.repeat(19_000) } });
    const many = payload(...Array.from({ length: 10 }, (_, i) => ({ ...big, key: `big${i}` })));
    expect(JSON.stringify(many).length).toBeGreaterThan(100 * 1024);
    await post(many, true).expect(200);
    // Refused from the declared length alone, before any of the body is read.
    const server = app.getHttpServer();
    if (!server.listening) await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    const status = await new Promise<number>((resolve, reject) => {
      const req = httpRequest(
        { port, method: 'POST', path: '/instructor/courses/import', headers: { 'content-type': 'application/json', 'content-length': 9 * 1024 * 1024 } },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
          req.destroy();
        },
      );
      req.on('error', reject);
      req.flushHeaders();
    });
    expect(status).toBe(413);
  });
});
