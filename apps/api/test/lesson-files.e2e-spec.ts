import { type CanActivate, type ExecutionContext, type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AuditService } from '../src/audit/audit.service';
import { type AuthUser } from '../src/auth/auth-user';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { RolesGuard } from '../src/auth/roles.guard';
import { AuthoringController } from '../src/authoring/authoring.controller';
import { AuthoringService } from '../src/authoring/authoring.service';
import { type AppConfigService } from '../src/config/app-config.service';
import { AccessService } from '../src/courses/access.service';
import { CoursePermissions } from '../src/courses/course-permissions';
import { type ExamsService } from '../src/exams/exams.service';
import { type ImagingService } from '../src/imaging/imaging.service';
import { LearningService } from '../src/learning/learning.service';
import { MailService } from '../src/mail/mail.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { CollaboratorsService } from '../src/teaching/collaborators.service';

/**
 * Assignment reference files, and what submission doesn't require, against the local
 * Postgres (DATABASE_URL in apps/api/.env). Everything carries a run prefix and is deleted.
 */
const RUN = `lf${Date.now().toString(36)}`;

describe('Assignment reference files (e2e, database)', () => {
  let app: INestApplication;
  const prisma = new PrismaService();
  const users = {} as Record<'faculty' | 'other' | 'learner' | 'outsider', { id: string; role: AuthUser['role'] }>;
  let actor: keyof typeof users = 'faculty';
  const as = (who: keyof typeof users): AuthUser => ({ userId: users[who].id, sessionId: 's', role: users[who].role });
  const fakeAuth: CanActivate = {
    canActivate(context: ExecutionContext) {
      context.switchToHttp().getRequest().user = as(actor);
      return true;
    },
  };
  const config = { get: () => false, isProduction: true } as unknown as AppConfigService;
  let access: AccessService;
  let learning: LearningService;
  let categoryId = '';
  let courseId = '';
  let chapterId = '';
  let assignmentId = '';
  const asset = {} as Record<'pdf' | 'png' | 'notDeidentified' | 'slides' | 'pending' | 'othersPdf' | 'thumb' | 'dicom', string>;

  const lessonBody = (extra: Record<string, unknown> = {}) => ({
    title: 'Logbook: ten anomaly scans',
    description: null,
    kind: 'ASSIGNMENT',
    isPreview: false,
    mediaAssetId: null,
    skippable: false,
    passPercent: null,
    instructions: 'Upload ten de-identified anomaly-scan images with your measurements.',
    points: 10,
    submissionKinds: ['IMAGE', 'PDF'],
    exam: null,
    ...extra,
  });
  const patch = (lessonId: string, body: object) =>
    request(app.getHttpServer()).patch(`/instructor/lessons/${lessonId}`).send(body);
  const lessonOf = (body: { chapters: { lessons: { id: string }[] }[] }, id: string) =>
    body.chapters.flatMap((c) => c.lessons).find((l) => l.id === id) as unknown as Record<string, unknown> & {
      attachments: { assetId: string; name: string; mimeType: string }[];
    };

  beforeAll(async () => {
    for (const role of ['faculty', 'other', 'learner', 'outsider'] as const) {
      const dbRole = role === 'faculty' || role === 'other' ? 'FACULTY' : 'LEARNER';
      const user = await prisma.user.create({ data: { email: `${RUN}-${role}@example.test`, displayName: `${RUN} ${role}`, role: dbRole } });
      users[role] = { id: user.id, role: dbRole };
    }
    const file = async (name: keyof typeof asset, data: Partial<{ kind: 'PDF' | 'IMAGE' | 'DICOM'; mimeType: string; status: 'READY' | 'PENDING'; deidentified: boolean; owner: string }>) => {
      const row = await prisma.mediaAsset.create({
        data: {
          kind: data.kind ?? 'PDF',
          status: data.status ?? 'READY',
          storageKey: `${RUN}/${name}-${randomUUID()}`,
          mimeType: data.mimeType ?? 'application/pdf',
          originalName: `${name}.${(data.mimeType ?? 'application/pdf').split('/')[1]}`,
          deidentified: data.deidentified ?? true,
          ownerId: data.owner ?? users.faculty.id,
        },
      });
      asset[name] = row.id;
    };
    await file('pdf', {});
    await file('png', { kind: 'IMAGE', mimeType: 'image/png' });
    await file('notDeidentified', { kind: 'IMAGE', mimeType: 'image/png', deidentified: false });
    await file('slides', { mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
    await file('pending', { status: 'PENDING' });
    await file('othersPdf', { owner: users.other.id });
    await file('thumb', { kind: 'IMAGE', mimeType: 'image/png', deidentified: false });
    await file('dicom', { kind: 'DICOM', mimeType: 'application/dicom' });

    categoryId = (await prisma.category.create({ data: { slug: `${RUN}-cat`, name: `${RUN} Category` } })).id;
    const course = await prisma.course.create({
      data: {
        slug: `${RUN}-course`,
        title: 'Fetal anomaly scanning',
        shortDescription: 'The second-trimester anomaly scan, step by step.',
        learnings: ['Recognise major structural anomalies'],
        categoryId,
        thumbnailAssetId: asset.thumb,
        isFree: true,
        instructorId: users.faculty.id,
        status: 'DRAFT',
      },
    });
    courseId = course.id;
    chapterId = (await prisma.chapter.create({ data: { courseId, title: 'Second trimester', position: 1 } })).id;
    assignmentId = (
      await prisma.lesson.create({ data: { courseId, chapterId, position: 1, title: 'Logbook', kind: 'ASSIGNMENT', instructions: 'Upload ten scans.' } })
    ).id;
    await prisma.lesson.create({ data: { courseId, chapterId, position: 2, title: 'Measure the HC', kind: 'IMAGING', passPercent: 60 } });

    const moduleRef = await Test.createTestingModule({
      controllers: [AuthoringController],
      providers: [
        AuthoringService,
        AuditService,
        CoursePermissions,
        RolesGuard,
        { provide: PrismaService, useValue: prisma },
        { provide: CollaboratorsService, useValue: {} },
        { provide: NotificationsService, useValue: { notify: jest.fn() } },
        { provide: MailService, useValue: { enabled: false, sendInBackground: jest.fn() } },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(fakeAuth)
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    access = new AccessService(prisma, new CoursePermissions(prisma), config);
    learning = new LearningService(
      prisma,
      access,
      new AuditService(prisma),
      { publicCase: jest.fn().mockResolvedValue(null) } as unknown as ImagingService,
      {} as ExamsService,
    );
  });

  afterAll(async () => {
    const ids = Object.values(users).map((u) => u.id);
    await prisma.course.deleteMany({ where: { id: courseId } });
    await prisma.mediaAsset.deleteMany({ where: { ownerId: { in: ids } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await app?.close();
    await prisma.$disconnect();
  });

  beforeEach(() => {
    actor = 'faculty';
  });

  // ---- Assignment reference files ----

  it('saves reference files in order and lists them for the editor', async () => {
    const res = await patch(assignmentId, lessonBody({ attachmentAssetIds: [asset.png, asset.pdf] })).expect(200);
    expect(lessonOf(res.body, assignmentId).attachments).toEqual([
      { assetId: asset.png, name: 'png.png', mimeType: 'image/png' },
      { assetId: asset.pdf, name: 'pdf.pdf', mimeType: 'application/pdf' },
    ]);
  });

  it('keeps them when the form sends no list, and clears them with an empty one', async () => {
    await patch(assignmentId, lessonBody({ attachmentAssetIds: [asset.pdf] })).expect(200);
    const kept = await patch(assignmentId, lessonBody({ title: 'Logbook (renamed)' })).expect(200);
    expect(lessonOf(kept.body, assignmentId).attachments.map((a) => a.assetId)).toEqual([asset.pdf]);
    const cleared = await patch(assignmentId, lessonBody({ attachmentAssetIds: [] })).expect(200);
    expect(lessonOf(cleared.body, assignmentId).attachments).toEqual([]);
  });

  it.each([
    ['not confirmed de-identified', 'notDeidentified', /de-identified/],
    ['slides (the viewer shows PDF and images only)', 'slides', /PDF or JPEG/],
    ['an unfinished upload', 'pending', /not finished/],
    ["another instructor's file", 'othersPdf', /Unknown file/],
  ] as const)('refuses %s', async (_label, name, message) => {
    const res = await patch(assignmentId, lessonBody({ attachmentAssetIds: [asset[name]] })).expect(400);
    expect(JSON.stringify(res.body)).toMatch(message);
    expect(await prisma.lessonAttachment.count({ where: { lessonId: assignmentId, assetId: asset[name] } })).toBe(0);
  });

  it('drops them when the lesson stops being an assignment', async () => {
    const lesson = await prisma.lesson.create({ data: { courseId, chapterId, position: 3, title: 'Brief', kind: 'ASSIGNMENT', instructions: 'Read.' } });
    await patch(lesson.id, lessonBody({ attachmentAssetIds: [asset.pdf] })).expect(200);
    await patch(lesson.id, lessonBody({ kind: 'PDF', instructions: null, points: null, submissionKinds: [] })).expect(200);
    expect(await prisma.lessonAttachment.count({ where: { lessonId: lesson.id } })).toBe(0);
    await prisma.lesson.delete({ where: { id: lesson.id } });
  });

  it('shows them to enrolled learners, who open them through the media access check', async () => {
    await patch(assignmentId, lessonBody({ attachmentAssetIds: [asset.pdf, asset.png] })).expect(200);
    await prisma.course.update({ where: { id: courseId }, data: { status: 'PUBLISHED' } });
    await prisma.enrollment.create({ data: { userId: users.learner.id, courseId } });
    try {
      const detail = await learning.lesson(as('learner'), assignmentId);
      expect(detail.assignment?.attachments.map((a) => a.assetId)).toEqual([asset.pdf, asset.png]);
      await expect(access.assertAssetAccess(as('learner'), asset.pdf)).resolves.toBeUndefined();
      await expect(access.assertAssetAccess(as('learner'), asset.png)).resolves.toBeUndefined();
      // Not enrolled: no signed URL.
      await expect(access.assertAssetAccess(as('outsider'), asset.pdf)).rejects.toMatchObject({ status: 403 });
      // Trashed lesson: its files are no longer served.
      await prisma.lesson.update({ where: { id: assignmentId }, data: { deletedAt: new Date() } });
      await expect(access.assertAssetAccess(as('learner'), asset.pdf)).rejects.toMatchObject({ status: 404 });
    } finally {
      await prisma.lesson.update({ where: { id: assignmentId }, data: { deletedAt: null } });
      await prisma.enrollment.deleteMany({ where: { courseId } });
      await prisma.course.update({ where: { id: courseId }, data: { status: 'DRAFT' } });
    }
  });

  // ---- Submission: lesson files and imaging cases stay optional ----

  it('submits for review with an imaging lesson that has no case yet and no video or PDF files', async () => {
    const submitted = await request(app.getHttpServer()).post(`/instructor/courses/${courseId}/submit`).expect(200);
    expect(submitted.body.status).toBe('IN_REVIEW');
    await prisma.course.update({ where: { id: courseId }, data: { status: 'DRAFT' } });
    await prisma.courseReviewEvent.deleteMany({ where: { courseId } });
  });
});
