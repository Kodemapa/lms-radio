import { Injectable, Logger, UnprocessableEntityException } from '@nestjs/common';
import {
  chapterImportKey,
  CourseImportSchema,
  courseImportPcpndtErrors,
  importIssueToError,
  sortImportErrors,
  type CourseImport,
  type CourseImportError,
  type CourseImportResult,
  type ImportChangeCounts,
  type ImportChapter,
  type ImportCourse,
  type ImportLesson,
  type ImportQuestion,
} from '@obgyn/types';
import { type LessonKind, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { type AuthUser } from '../auth/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { slugify } from './authoring.service';
import { checkImageUrl, RemoteImageError, RemoteImageFetcher, type RemoteImage } from './remote-image';

/** All courses of one file are written in one transaction; a big workbook needs more than Prisma's 5 s. */
const TRANSACTION_TIMEOUT_MS = 120_000;
const THUMBNAIL_CONCURRENCY = 4;
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;

type Owner = { id: string; name: string };

const EXISTING_SELECT = {
  id: true,
  slug: true,
  title: true,
  status: true,
  instructorId: true,
  importKey: true,
  chapters: { select: { id: true, importKey: true, deletedAt: true, position: true } },
  lessons: {
    select: {
      id: true,
      importKey: true,
      kind: true,
      chapterId: true,
      deletedAt: true,
      position: true,
      _count: { select: { questions: { where: { imported: false } } } },
    },
  },
  bankQuestions: { where: { imported: true }, select: { id: true, text: true } },
} satisfies Prisma.CourseSelect;
type ExistingCourse = Prisma.CourseGetPayload<{ select: typeof EXISTING_SELECT }>;

interface ChapterStep {
  input: ImportChapter;
  key: string;
  id: string;
  create: boolean;
}
interface LessonStep {
  input: ImportLesson;
  id: string;
  chapterId: string;
  create: boolean;
  /** Existing lesson's kind (update only). */
  previousKind: LessonKind | null;
}
interface QuestionStep {
  input: ImportQuestion;
  id: string;
  create: boolean;
}

/** Everything one course needs, worked out before anything is written. */
interface CoursePlan {
  input: ImportCourse;
  id: string;
  existing: ExistingCourse | null;
  owner: Owner;
  categoryId: string;
  chapters: ChapterStep[];
  lessons: LessonStep[];
  questions: QuestionStep[];
  trashChapterIds: string[];
  trashLessonIds: string[];
  deleteQuestionIds: string[];
  counts: { chapters: ImportChangeCounts; lessons: ImportChangeCounts; questions: ImportChangeCounts };
}

interface StoredThumbnail {
  assetId: string;
  storageKey: string;
  image: RemoteImage;
}

const questionMatchKey = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');
const cleanList = (items: string[]) => [...new Set(items.map((item) => item.trim()).filter(Boolean))];

/**
 * Bulk course import (docs/02-ARCHITECTURE.md, "Decisions log: bulk course import").
 *
 * The workbook is the source of truth for what it covers: course details, pricing,
 * and the chapters, lessons and questions it created. Everything else is kept:
 * media files, exam settings, entrance test, certificate template, and anything
 * added in the editor. Courses always stay DRAFT; only drafts can be updated.
 */
@Injectable()
export class CourseImportService {
  private readonly logger = new Logger(CourseImportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly images: RemoteImageFetcher,
  ) {}

  async import(user: AuthUser, body: unknown, dryRun: boolean): Promise<CourseImportResult> {
    const parsed = CourseImportSchema.safeParse(body);
    if (!parsed.success) {
      this.reject(parsed.error.issues.map((issue) => importIssueToError(body, issue.path, issue.message)));
    }
    const data = parsed.data;

    // PC-PNDT (CLAUDE.md rule 1): checked again here, whatever the client did.
    const pcpndt = courseImportPcpndtErrors(data);
    if (pcpndt.length > 0) {
      await this.audit.log({
        actorId: user.userId,
        action: 'compliance.pcpndt_blocked',
        resource: 'course-import',
        metadata: { cells: pcpndt.map(({ sheet, row, column, message }) => ({ sheet, row, column, message })) },
      });
      this.reject(pcpndt);
    }

    const errors: CourseImportError[] = [];
    const owners = await this.resolveOwners(user, data, errors);
    const categories = await this.resolveCategories(data, errors);
    data.courses.forEach((course) => {
      if (!course.thumbnailUrl) return;
      try {
        checkImageUrl(course.thumbnailUrl);
      } catch (error) {
        if (!(error instanceof RemoteImageError)) throw error;
        errors.push({ sheet: 'Courses', row: course.row ?? null, column: 'thumbnail_url', message: error.message });
      }
    });
    if (errors.length > 0) this.reject(errors);

    const plans = await this.plan(data, owners, categories, errors);
    if (errors.length > 0) this.reject(errors);

    if (dryRun) return { dryRun: true, courses: plans.map((plan) => this.summary(plan, false)) };

    const thumbnails = await this.storeThumbnails(plans, errors);
    if (errors.length > 0) {
      await this.removeThumbnails(thumbnails);
      this.reject(errors);
    }

    try {
      await this.prisma.$transaction(
        async (tx) => {
          for (const plan of plans) await this.apply(tx, plan, thumbnails.get(plan.id) ?? null);
        },
        { timeout: TRANSACTION_TIMEOUT_MS, maxWait: 10_000 },
      );
    } catch (error) {
      await this.removeThumbnails(thumbnails);
      throw error;
    }

    for (const plan of plans) {
      await this.audit.log({
        actorId: user.userId,
        action: 'course.imported',
        resource: 'course',
        resourceId: plan.id,
        metadata: {
          action: plan.existing ? 'updated' : 'created',
          importKey: plan.input.key,
          ownerId: plan.owner.id,
          thumbnail: thumbnails.has(plan.id),
          ...plan.counts,
        },
      });
    }
    return { dryRun: false, courses: plans.map((plan) => this.summary(plan, true)) };
  }

  private reject(errors: CourseImportError[]): never {
    throw new UnprocessableEntityException({ code: 'IMPORT_INVALID', errors: sortImportErrors(errors) });
  }

  private summary(plan: CoursePlan, written: boolean): CourseImportResult['courses'][number] {
    return {
      key: plan.input.key,
      title: plan.input.details.title,
      action: plan.existing ? 'updated' : 'created',
      id: plan.existing || written ? plan.id : null,
      ownerName: plan.owner.name,
      ...plan.counts,
      thumbnail: plan.input.thumbnailUrl !== null,
    };
  }

  // ---- Owners and categories ---------------------------------------------------------------

  /** Faculty import for themselves; admins may name an instructor by email. */
  private async resolveOwners(user: AuthUser, data: CourseImport, errors: CourseImportError[]): Promise<Map<number, Owner>> {
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: user.userId }, select: { id: true, email: true, displayName: true } });
    const self: Owner = { id: me.id, name: me.displayName };
    const owners = new Map<number, Owner>();
    const isAdmin = user.role === 'ADMIN';
    const emails = [...new Set(data.courses.map((c) => c.instructorEmail).filter((e): e is string => !!e))];
    const users = isAdmin && emails.length
      ? await this.prisma.user.findMany({
          where: { email: { in: emails, mode: 'insensitive' } },
          select: { id: true, email: true, displayName: true, role: true, deletedAt: true, blockedAt: true },
        })
      : [];

    data.courses.forEach((course, i) => {
      const email = course.instructorEmail;
      const fail = (message: string) => errors.push({ sheet: 'Courses', row: course.row ?? null, column: 'instructor_email', message });
      if (!email || email === me.email?.toLowerCase()) return owners.set(i, self);
      if (!isAdmin) return fail('Only admins can import courses for another instructor. Leave instructor_email empty.');
      const found = users.find((u) => u.email?.toLowerCase() === email);
      if (!found || found.deletedAt) return fail(`No user with the email ${email}`);
      if (found.blockedAt) return fail(`${email} is blocked`);
      if (found.role !== 'FACULTY' && found.role !== 'ADMIN') return fail(`${email} is not an instructor`);
      owners.set(i, { id: found.id, name: found.displayName });
    });
    return owners;
  }

  /** Category by slug, or by name when exactly one category has it. Never created here. */
  private async resolveCategories(data: CourseImport, errors: CourseImportError[]): Promise<Map<number, string>> {
    const all = await this.prisma.category.findMany({ select: { id: true, slug: true, name: true } });
    const result = new Map<number, string>();
    data.courses.forEach((course, i) => {
      const wanted = course.category.trim().toLowerCase();
      const bySlug = all.find((c) => c.slug.toLowerCase() === wanted);
      const byName = all.filter((c) => c.name.trim().toLowerCase() === wanted);
      const fail = (message: string) => errors.push({ sheet: 'Courses', row: course.row ?? null, column: 'category', message });
      if (bySlug) result.set(i, bySlug.id);
      else if (byName.length === 1) result.set(i, byName[0]!.id);
      else if (byName.length > 1) fail(`Several categories are called “${course.category}”. Use the slug instead: ${byName.map((c) => c.slug).join(', ')}`);
      else fail(`Unknown category “${course.category}”. Use the slug or name of an existing category.`);
    });
    return result;
  }

  // ---- Planning -------------------------------------------------------------------------

  private async plan(
    data: CourseImport,
    owners: Map<number, Owner>,
    categories: Map<number, string>,
    errors: CourseImportError[],
  ): Promise<CoursePlan[]> {
    const pairs = data.courses.map((course, i) => ({ instructorId: owners.get(i)!.id, importKey: course.key }));
    const existing = await this.prisma.course.findMany({ where: { OR: pairs }, select: EXISTING_SELECT });
    const seen = new Set<string>();

    return data.courses.map((input, i) => {
      const owner = owners.get(i)!;
      const ownerKey = `${owner.id}|${input.key}`;
      const courseError = (column: string | null, message: string) => errors.push({ sheet: 'Courses', row: input.row ?? null, column, message });
      if (seen.has(ownerKey)) courseError('course_key', `course_key “${input.key}” appears twice for ${owner.name}`);
      seen.add(ownerKey);

      const current = existing.find((c) => c.instructorId === owner.id && c.importKey === input.key) ?? null;
      if (current && current.status !== 'DRAFT') {
        const status = current.status === 'IN_REVIEW' ? 'in review' : current.status.toLowerCase();
        courseError(
          'course_key',
          `course_key “${input.key}” is the course “${current.title}”, which is ${status}. Only draft courses can be updated by an import; use a new course_key to create another course.`,
        );
      }
      return this.planCourse(input, current, owner, categories.get(i)!, errors);
    });
  }

  private planCourse(
    input: ImportCourse,
    existing: ExistingCourse | null,
    owner: Owner,
    categoryId: string,
    errors: CourseImportError[],
  ): CoursePlan {
    const counts = {
      chapters: { added: 0, updated: 0, removed: 0 },
      lessons: { added: 0, updated: 0, removed: 0 },
      questions: { added: 0, updated: 0, removed: 0 },
    };

    // Chapters: matched by chapter_key (or lower-cased title) among those the import created.
    const oldChapters = new Map((existing?.chapters ?? []).filter((c) => c.importKey).map((c) => [c.importKey!, c]));
    const chapters: ChapterStep[] = input.chapters.map((chapter) => {
      const key = chapterImportKey(chapter);
      const match = oldChapters.get(key);
      counts.chapters[match ? 'updated' : 'added'] += 1;
      return { input: chapter, key, id: match?.id ?? randomUUID(), create: !match };
    });

    // Lessons: matched by lesson_key among those the import created (trashed ones come back).
    const oldLessons = new Map((existing?.lessons ?? []).filter((l) => l.importKey).map((l) => [l.importKey!, l]));
    const lessons: LessonStep[] = [];
    input.chapters.forEach((chapter, c) =>
      chapter.lessons.forEach((lesson) => {
        const match = oldLessons.get(lesson.key);
        counts.lessons[match ? 'updated' : 'added'] += 1;
        if (match && match.kind !== lesson.kind && match._count.questions > 0 && !(match.kind === 'VIDEO' && lesson.kind === 'QUIZ')) {
          errors.push({
            sheet: 'Curriculum',
            row: lesson.row ?? null,
            column: 'kind',
            message: `This lesson has questions added in the editor, so it can't change from ${match.kind} to ${lesson.kind}. Delete them first, or keep its kind.`,
          });
        }
        lessons.push({ input: lesson, id: match?.id ?? randomUUID(), chapterId: chapters[c]!.id, create: !match, previousKind: match?.kind ?? null });
      }),
    );

    // Imported lessons that left the sheet go to the trash.
    const keptKeys = new Set(lessons.map((l) => l.input.key));
    const trashLessonIds = (existing?.lessons ?? [])
      .filter((l) => l.importKey && !l.deletedAt && !keptKeys.has(l.importKey))
      .map((l) => l.id);
    counts.lessons.removed = trashLessonIds.length;

    // Import-created chapters left out of the sheet go to the trash once empty
    // (a chapter that still holds lessons added in the editor stays).
    const keptChapterKeys = new Set(chapters.map((c) => c.key));
    const trashChapterIds = (existing?.chapters ?? [])
      .filter((c) => c.importKey && !c.deletedAt && !keptChapterKeys.has(c.importKey))
      .filter((c) => !(existing?.lessons ?? []).some((l) => l.chapterId === c.id && !l.deletedAt && !l.importKey))
      .map((c) => c.id);
    counts.chapters.removed = trashChapterIds.length;

    // Questions: imported bank questions matched by their text.
    const pool = new Map<string, string[]>();
    for (const q of existing?.bankQuestions ?? []) {
      const key = questionMatchKey(q.text);
      pool.set(key, [...(pool.get(key) ?? []), q.id]);
    }
    const questions: QuestionStep[] = input.questions.map((q) => {
      const id = pool.get(questionMatchKey(q.question.text))?.shift();
      counts.questions[id ? 'updated' : 'added'] += 1;
      return { input: q, id: id ?? randomUUID(), create: !id };
    });
    const deleteQuestionIds = [...pool.values()].flat();
    counts.questions.removed = deleteQuestionIds.length;

    return {
      input,
      id: existing?.id ?? randomUUID(),
      existing,
      owner,
      categoryId,
      chapters,
      lessons,
      questions,
      trashChapterIds,
      trashLessonIds,
      deleteQuestionIds,
      counts,
    };
  }

  // ---- Thumbnails -----------------------------------------------------------------------------

  /** Downloads each thumbnail_url and stores it, before the transaction (no network inside it). */
  private async storeThumbnails(plans: CoursePlan[], errors: CourseImportError[]): Promise<Map<string, StoredThumbnail>> {
    const stored = new Map<string, StoredThumbnail>();
    const queue = plans.filter((plan) => plan.input.thumbnailUrl);
    const worker = async () => {
      for (let plan = queue.shift(); plan; plan = queue.shift()) {
        const row = plan.input.row ?? null;
        try {
          const image = await this.images.fetch(plan.input.thumbnailUrl!);
          const assetId = randomUUID();
          const storageKey = `uploads/${plan.owner.id}/${assetId}.${EXTENSIONS[image.mimeType]}`;
          await this.storage.putBuffer(storageKey, image.bytes, image.mimeType);
          stored.set(plan.id, { assetId, storageKey, image });
        } catch (error) {
          if (!(error instanceof RemoteImageError)) this.logger.warn(`Thumbnail import failed: ${(error as Error).message}`);
          const message = error instanceof RemoteImageError ? error.message : 'The image could not be downloaded';
          errors.push({ sheet: 'Courses', row, column: 'thumbnail_url', message });
        }
      }
    };
    await Promise.all(Array.from({ length: THUMBNAIL_CONCURRENCY }, worker));
    return stored;
  }

  private async removeThumbnails(thumbnails: Map<string, StoredThumbnail>): Promise<void> {
    await Promise.all(
      [...thumbnails.values()].map((t) =>
        this.storage.remove(t.storageKey).catch((error: Error) => this.logger.warn(`Could not remove ${t.storageKey}: ${error.message}`)),
      ),
    );
  }

  // ---- Writing ------------------------------------------------------------------------------------

  private async apply(tx: Prisma.TransactionClient, plan: CoursePlan, thumbnail: StoredThumbnail | null): Promise<void> {
    const { input, id: courseId } = plan;
    const deletedAt = new Date();

    if (thumbnail) {
      await tx.mediaAsset.create({
        data: {
          id: thumbnail.assetId,
          kind: 'IMAGE',
          status: 'READY',
          storageKey: thumbnail.storageKey,
          mimeType: thumbnail.image.mimeType,
          sizeBytes: thumbnail.image.bytes.length,
          originalName: thumbnail.image.fileName,
          // Thumbnails are public, as with instructor image uploads.
          isPublic: true,
          ownerId: plan.owner.id,
        },
      });
    }

    const d = input.details;
    const p = input.pricing;
    const courseData = {
      title: d.title.trim(),
      shortDescription: d.shortDescription.trim(),
      description: d.description.trim(),
      categoryId: plan.categoryId,
      level: d.level,
      language: d.language,
      tags: cleanList(d.tags).map((tag) => tag.toLowerCase()),
      learnings: cleanList(d.learnings),
      requirements: cleanList(d.requirements),
      sequentialAccess: d.sequentialAccess,
      metaTitle: d.metaTitle?.trim() || null,
      metaDescription: d.metaDescription?.trim() || null,
      metaKeywords: d.metaKeywords?.trim() || null,
      isFree: p.isFree,
      pricePaise: p.isFree ? 0 : p.pricePaise,
      discountPricePaise: p.isFree ? null : p.discountPricePaise,
      certificateEnabled: p.certificateEnabled,
      certificateFeePaise: p.isFree && p.certificateEnabled ? p.certificateFeePaise : null,
      ...(thumbnail ? { thumbnailAssetId: thumbnail.assetId } : {}),
    };
    if (plan.existing) {
      await tx.course.update({ where: { id: courseId }, data: courseData });
    } else {
      await tx.course.create({
        data: { id: courseId, slug: slugify(d.title), importKey: input.key, instructorId: plan.owner.id, status: 'DRAFT', ...courseData },
      });
    }

    // Chapters: the sheet's order first, then the course's other live chapters as they were.
    const chapterIds = new Set(plan.chapters.map((c) => c.id));
    const otherChapters = (plan.existing?.chapters ?? [])
      .filter((c) => !c.deletedAt && !chapterIds.has(c.id) && !plan.trashChapterIds.includes(c.id))
      .sort((a, b) => a.position - b.position);
    await tx.chapter.createMany({
      data: plan.chapters
        .map((c, i) => ({ step: c, position: i + 1 }))
        .filter(({ step }) => step.create)
        .map(({ step, position }) => ({
          id: step.id,
          courseId,
          position,
          title: step.input.title.trim(),
          description: step.input.description?.trim() || null,
          importKey: step.key,
        })),
    });
    for (const [i, step] of plan.chapters.entries()) {
      if (step.create) continue;
      await tx.chapter.update({
        where: { id: step.id },
        data: { position: i + 1, title: step.input.title.trim(), description: step.input.description?.trim() || null, deletedAt: null },
      });
    }
    for (const [i, chapter] of otherChapters.entries()) {
      await tx.chapter.update({ where: { id: chapter.id }, data: { position: plan.chapters.length + i + 1 } });
    }

    // Lessons: trash first, so a chapter's remaining editor-made lessons can follow the sheet's.
    if (plan.trashLessonIds.length) {
      await tx.lesson.updateMany({ where: { id: { in: plan.trashLessonIds } }, data: { deletedAt } });
    }
    const position = new Map<string, number>();
    const nextPosition = (chapterId: string) => {
      const next = (position.get(chapterId) ?? 0) + 1;
      position.set(chapterId, next);
      return next;
    };
    const lessonRows = plan.lessons.map((step) => ({ step, position: nextPosition(step.chapterId) }));
    await tx.lesson.createMany({
      data: lessonRows
        .filter(({ step }) => step.create)
        .map(({ step, position: pos }) => ({
          id: step.id,
          courseId,
          chapterId: step.chapterId,
          position: pos,
          importKey: step.input.key,
          ...lessonFields(step.input),
        })),
    });
    for (const { step, position: pos } of lessonRows) {
      if (step.create) continue;
      const kindChanged = step.previousKind !== step.input.kind;
      await tx.lesson.update({
        where: { id: step.id },
        data: {
          chapterId: step.chapterId,
          position: pos,
          deletedAt: null,
          ...lessonFields(step.input),
          // A new kind can't keep the old kind's file; exam settings belong to quizzes only.
          ...(kindChanged ? { mediaAssetId: null, durationSec: null } : {}),
          ...(step.input.kind !== 'QUIZ' ? NO_EXAM : {}),
        },
      });
      if (kindChanged && step.previousKind === 'VIDEO' && step.input.kind === 'QUIZ') {
        await tx.quizQuestion.updateMany({ where: { lessonId: step.id }, data: { atSec: null } });
      }
      // Reference files belong to assignments (the import never adds them; the editor does).
      if (kindChanged && step.previousKind === 'ASSIGNMENT') {
        await tx.lessonAttachment.deleteMany({ where: { lessonId: step.id } });
      }
    }
    // Editor-made lessons in the sheet's chapters follow the imported ones.
    const importedIds = new Set(plan.lessons.map((l) => l.id));
    const handMade = (plan.existing?.lessons ?? [])
      .filter((l) => !l.deletedAt && !importedIds.has(l.id) && !plan.trashLessonIds.includes(l.id) && chapterIds.has(l.chapterId))
      .sort((a, b) => a.position - b.position);
    for (const lesson of handMade) {
      await tx.lesson.update({ where: { id: lesson.id }, data: { position: nextPosition(lesson.chapterId) } });
    }
    if (plan.trashChapterIds.length) {
      // Same timestamp as the lessons trashed above, so restoring a chapter brings them back with it.
      await tx.lesson.updateMany({ where: { chapterId: { in: plan.trashChapterIds }, deletedAt: null }, data: { deletedAt } });
      await tx.chapter.updateMany({ where: { id: { in: plan.trashChapterIds } }, data: { deletedAt } });
    }

    await this.applyQuestions(tx, plan);
  }

  private async applyQuestions(tx: Prisma.TransactionClient, plan: CoursePlan): Promise<void> {
    const courseId = plan.id;
    // Quiz copies of imported questions are rebuilt from the sheet every time.
    await tx.quizQuestion.deleteMany({ where: { imported: true, lesson: { courseId } } });
    if (plan.deleteQuestionIds.length) await tx.bankQuestion.deleteMany({ where: { id: { in: plan.deleteQuestionIds } } });
    if (plan.questions.length === 0) return;

    const topicIds = await this.ensureTopics(tx, courseId, plan.questions.map((q) => q.input.question.topic?.trim() ?? '').filter(Boolean));
    const topicOf = (q: ImportQuestion) => (q.question.topic?.trim() ? (topicIds.get(q.question.topic.trim().toLowerCase()) ?? null) : null);
    const bankData = (q: ImportQuestion) => ({
      topicId: topicOf(q),
      text: q.question.text,
      explanation: q.question.explanation || null,
      allowMultiple: q.question.options.filter((o) => o.isCorrect).length > 1,
      options: q.question.options,
    });
    await tx.bankQuestion.createMany({
      data: plan.questions.filter((q) => q.create).map((q) => ({ id: q.id, courseId, imported: true, ...bankData(q.input) })),
    });
    for (const q of plan.questions) {
      if (!q.create) await tx.bankQuestion.update({ where: { id: q.id }, data: bankData(q.input) });
    }

    // Quiz questions go after any the instructor added in the editor.
    const lessonIdByKey = new Map(plan.lessons.map((l) => [l.input.key, l.id]));
    const forQuizzes = plan.questions.filter((q) => q.input.quizLessonKey);
    if (forQuizzes.length === 0) return;
    const lessonIds = [...new Set(forQuizzes.map((q) => lessonIdByKey.get(q.input.quizLessonKey!)!))];
    const last = await tx.quizQuestion.groupBy({ by: ['lessonId'], where: { lessonId: { in: lessonIds } }, _max: { position: true } });
    const position = new Map(last.map((row) => [row.lessonId, row._max.position ?? 0]));
    const questionRows: Prisma.QuizQuestionCreateManyInput[] = [];
    const optionRows: Prisma.QuizOptionCreateManyInput[] = [];
    for (const q of forQuizzes) {
      const lessonId = lessonIdByKey.get(q.input.quizLessonKey!)!;
      const next = (position.get(lessonId) ?? 0) + 1;
      position.set(lessonId, next);
      const id = randomUUID();
      const bank = bankData(q.input);
      questionRows.push({
        id,
        lessonId,
        position: next,
        text: bank.text,
        explanation: bank.explanation,
        allowMultiple: bank.allowMultiple,
        bankQuestionId: q.id,
        topicId: bank.topicId,
        imported: true,
      });
      q.input.question.options.forEach((o, i) => optionRows.push({ questionId: id, position: i + 1, text: o.text, isCorrect: o.isCorrect }));
    }
    await tx.quizQuestion.createMany({ data: questionRows });
    await tx.quizOption.createMany({ data: optionRows });
  }

  /** Topic ids by lower-cased name, creating missing topics (as the question-bank import does). */
  private async ensureTopics(tx: Prisma.TransactionClient, courseId: string, names: string[]): Promise<Map<string, string>> {
    const existing = await tx.questionTopic.findMany({ where: { courseId }, select: { id: true, name: true, position: true } });
    const ids = new Map(existing.map((t) => [t.name.toLowerCase(), t.id]));
    let position = Math.max(0, ...existing.map((t) => t.position));
    for (const name of names) {
      const key = name.toLowerCase();
      if (ids.has(key)) continue;
      position += 1;
      const topic = await tx.questionTopic.create({ data: { courseId, name: name.slice(0, 80), position }, select: { id: true } });
      ids.set(key, topic.id);
    }
    return ids;
  }
}

const NO_EXAM = {
  examMode: false,
  examOpensAt: null,
  examClosesAt: null,
  examDurationMin: null,
  examProctored: false,
  examAiMonitoring: false,
  examAutoWarn: false,
  examMaxWarnings: 0,
} as const;

/** The sheet's lesson columns, keeping only what applies to the kind (as the editor does). */
function lessonFields(lesson: ImportLesson) {
  const gated = lesson.kind === 'QUIZ' || lesson.kind === 'ASSIGNMENT' || lesson.kind === 'IMAGING';
  return {
    title: lesson.title.trim(),
    description: lesson.description?.trim() || null,
    kind: lesson.kind,
    isPreview: lesson.isPreview,
    skippable: gated ? lesson.skippable : false,
    passPercent: lesson.kind === 'QUIZ' || lesson.kind === 'IMAGING' ? (lesson.passPercent ?? null) : null,
    instructions: lesson.kind === 'ASSIGNMENT' ? lesson.instructions?.trim() || null : null,
    points: lesson.kind === 'ASSIGNMENT' ? lesson.points : null,
    submissionKinds: lesson.kind === 'ASSIGNMENT' ? [...new Set(lesson.submissionKinds)] : [],
  };
}
