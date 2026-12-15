import { z } from 'zod';
import { BankQuestionInputSchema, cellText, type SheetCell } from './assessment.js';
import { findFetalSexDeterminationText } from './compliance.js';
import { ChapterInputSchema, CourseDetailsInputSchema, CoursePricingInputSchema, LessonInputSchema } from './instructor.js';

/**
 * Bulk course import from an Excel workbook (sheets: Courses, Curriculum, Questions).
 *
 * The browser parses the workbook with `parseCourseWorkbook` and the API validates
 * the result again with `CourseImportSchema`. Every part is built from the schema the
 * course editor itself uses, so an import can never hold something the editor would refuse.
 *
 * Re-uploading the same workbook updates the courses it created earlier instead of
 * duplicating them: courses are matched by `key` (per instructor), chapters by
 * `key` or lower-cased title, and lessons by `key` (both per course). See
 * docs/02-ARCHITECTURE.md, "Decisions log: bulk course import".
 */

// ---- Limits --------------------------------------------------------------------------

export const COURSE_IMPORT_LIMITS = {
  courses: 50,
  /** Across the whole workbook. */
  lessons: 2000,
  /** Across the whole workbook. */
  questions: 5000,
  /** Per course: the existing bank import's own limit. */
  questionsPerCourse: 1000,
  /** Accepted .xlsx size in the browser. */
  fileBytes: 5 * 1024 * 1024,
  /** JSON body limit for POST /instructor/courses/import (bigger than the API's 100 KB default). */
  bodyBytes: 8 * 1024 * 1024,
  /** thumbnail_url downloads. */
  thumbnailBytes: 5 * 1024 * 1024,
  thumbnailTimeoutMs: 10_000,
} as const;

export const COURSE_IMPORT_SHEETS = ['Courses', 'Curriculum', 'Questions'] as const;
export type CourseImportSheet = (typeof COURSE_IMPORT_SHEETS)[number];

/** Columns of each sheet, in template order. */
export const COURSE_IMPORT_COLUMNS = {
  Courses: [
    'course_key', 'title', 'short_description', 'description', 'category', 'level', 'language',
    'tags', 'learnings', 'requirements', 'sequential', 'is_free', 'price_inr', 'discount_price_inr',
    'certificate', 'certificate_fee_inr', 'thumbnail_url', 'instructor_email',
    'meta_title', 'meta_description', 'meta_keywords',
  ],
  Curriculum: [
    'course_key', 'chapter_key', 'chapter', 'chapter_description', 'lesson_key', 'lesson_title', 'kind',
    'lesson_description', 'preview', 'skippable', 'pass_percent', 'instructions', 'points', 'submission_kinds',
  ],
  Questions: [
    'course_key', 'quiz_lesson', 'topic', 'question',
    'option_a', 'option_b', 'option_c', 'option_d', 'option_e', 'option_f', 'option_g', 'option_h',
    'correct', 'explanation',
  ],
} as const satisfies Record<CourseImportSheet, readonly string[]>;

// ---- Payload ----------------------------------------------------------------------------

/**
 * course_key / chapter_key / lesson_key: a short ID the author picks, e.g. "FM01" or "fm01-l03".
 * Stored lower-cased, so "FM01" and "fm01" are the same key.
 */
export const ImportKeySchema = z
  .string()
  .trim()
  .min(1, 'Key is required')
  .max(40, 'Key is at most 40 characters')
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'Use letters, digits, ".", "_" or "-" only (no spaces)')
  .transform((key) => key.toLowerCase());

/** Spreadsheet row the item came from, so server-side errors can point at the cell too. */
const SourceRowSchema = z.number().int().min(2).optional();

/**
 * One lesson. Media files and exam settings stay in the editor: on re-upload an
 * existing lesson keeps its file and exam settings.
 */
// Files (media, attachments) are added in the course editor, never by the import.
export const ImportLessonSchema = LessonInputSchema.omit({ mediaAssetId: true, exam: true, attachmentAssetIds: true }).extend({
  key: ImportKeySchema,
  row: SourceRowSchema,
});
export type ImportLesson = z.infer<typeof ImportLessonSchema>;

export const ImportChapterSchema = ChapterInputSchema.extend({
  /** null = the lower-cased title is the key. */
  key: ImportKeySchema.nullable(),
  row: SourceRowSchema,
  lessons: z.array(ImportLessonSchema).min(1, 'A chapter needs at least one lesson'),
});
export type ImportChapter = z.infer<typeof ImportChapterSchema>;

/** The key that identifies an imported chapter on re-upload. */
export const chapterImportKey = (chapter: Pick<ImportChapter, 'key' | 'title'>): string =>
  chapter.key ?? chapter.title.trim().toLowerCase();

/** A bank question; with `quizLessonKey` it is also added to that QUIZ lesson. */
export const ImportQuestionSchema = z.object({
  question: BankQuestionInputSchema,
  quizLessonKey: ImportKeySchema.nullable(),
  row: SourceRowSchema,
});
export type ImportQuestion = z.infer<typeof ImportQuestionSchema>;

export const ImportCourseSchema = z
  .object({
    key: ImportKeySchema,
    row: SourceRowSchema,
    /** Category slug or name; must already exist (unknown categories are errors). */
    category: z.string().trim().min(1, 'Category is required').max(120),
    /** Admins only: the instructor who will own the course. null = the importer. */
    instructorEmail: z.string().trim().toLowerCase().email('Not a valid email address').max(254).nullable(),
    /** Optional https image; the API downloads it once and stores it as the course thumbnail. */
    thumbnailUrl: z
      .string()
      .trim()
      .max(2000)
      .url('Not a valid web address')
      .refine((url) => url.toLowerCase().startsWith('https://'), 'Thumbnail URL must start with https://')
      .nullable(),
    details: CourseDetailsInputSchema.omit({ categoryId: true, thumbnailAssetId: true, previewAssetId: true }),
    pricing: CoursePricingInputSchema,
    chapters: z.array(ImportChapterSchema).min(1, 'This course has no lessons in the Curriculum sheet'),
    questions: z.array(ImportQuestionSchema).max(COURSE_IMPORT_LIMITS.questionsPerCourse, `At most ${COURSE_IMPORT_LIMITS.questionsPerCourse} questions per course`),
  })
  .superRefine((course, ctx) => {
    const chapterKeys = new Set<string>();
    course.chapters.forEach((chapter, c) => {
      const key = chapterImportKey(chapter);
      if (chapterKeys.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['chapters', c, chapter.key ? 'key' : 'title'],
          message: chapter.key ? `chapter_key “${key}” is used twice in this course` : `Chapter “${chapter.title}” appears twice in this course`,
        });
      }
      chapterKeys.add(key);
    });

    const lessons = new Map<string, ImportLesson>();
    course.chapters.forEach((chapter, c) =>
      chapter.lessons.forEach((lesson, l) => {
        if (lessons.has(lesson.key)) {
          ctx.addIssue({ code: 'custom', path: ['chapters', c, 'lessons', l, 'key'], message: `lesson_key “${lesson.key}” is used twice in this course` });
        }
        lessons.set(lesson.key, lesson);
      }),
    );
    course.questions.forEach((q, i) => {
      if (q.quizLessonKey === null) return;
      const lesson = lessons.get(q.quizLessonKey);
      if (!lesson) {
        ctx.addIssue({ code: 'custom', path: ['questions', i, 'quizLessonKey'], message: `No lesson with lesson_key “${q.quizLessonKey}” in this course` });
      } else if (lesson.kind !== 'QUIZ') {
        ctx.addIssue({ code: 'custom', path: ['questions', i, 'quizLessonKey'], message: `Lesson “${q.quizLessonKey}” is a ${lesson.kind} lesson, not a QUIZ` });
      }
    });
  });
export type ImportCourse = z.infer<typeof ImportCourseSchema>;

export const CourseImportSchema = z
  .object({
    courses: z
      .array(ImportCourseSchema)
      .min(1, 'The Courses sheet has no courses')
      .max(COURSE_IMPORT_LIMITS.courses, `At most ${COURSE_IMPORT_LIMITS.courses} courses per file`),
  })
  .superRefine(({ courses }, ctx) => {
    const keys = new Set<string>();
    courses.forEach((course, i) => {
      // The same key for two different owners is fine (an admin importing for several instructors).
      const owner = `${course.instructorEmail ?? ''}\u0000${course.key}`;
      if (keys.has(owner)) ctx.addIssue({ code: 'custom', path: ['courses', i, 'key'], message: `course_key “${course.key}” appears twice` });
      keys.add(owner);
    });
    const lessonCount = courses.reduce((n, c) => n + c.chapters.reduce((m, ch) => m + ch.lessons.length, 0), 0);
    if (lessonCount > COURSE_IMPORT_LIMITS.lessons) {
      ctx.addIssue({ code: 'custom', path: ['courses'], message: `At most ${COURSE_IMPORT_LIMITS.lessons} lessons per file (this file has ${lessonCount})` });
    }
    const questionCount = courses.reduce((n, c) => n + c.questions.length, 0);
    if (questionCount > COURSE_IMPORT_LIMITS.questions) {
      ctx.addIssue({ code: 'custom', path: ['courses'], message: `At most ${COURSE_IMPORT_LIMITS.questions} questions per file (this file has ${questionCount})` });
    }
  });
export type CourseImport = z.infer<typeof CourseImportSchema>;

// ---- Errors and result ---------------------------------------------------------------------

/** A problem with one cell (or one row when `column` is null). Rows count from 1 as in Excel. */
export const CourseImportErrorSchema = z.object({
  sheet: z.enum(COURSE_IMPORT_SHEETS).nullable(),
  row: z.number().int().nullable(),
  column: z.string().nullable(),
  message: z.string(),
});
export type CourseImportError = z.infer<typeof CourseImportErrorSchema>;

const ChangeCountsSchema = z.object({
  added: z.number().int(),
  updated: z.number().int(),
  /** Chapters and lessons: moved to the curriculum trash (restorable). Questions: deleted. */
  removed: z.number().int(),
});
export type ImportChangeCounts = z.infer<typeof ChangeCountsSchema>;

/** What the API did (or, with ?dryRun=true, would do) for each course. */
export const CourseImportResultSchema = z.object({
  dryRun: z.boolean(),
  courses: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      action: z.enum(['created', 'updated']),
      /** null in a dry run for a course that would be created. */
      id: z.string().uuid().nullable(),
      ownerName: z.string(),
      chapters: ChangeCountsSchema,
      lessons: ChangeCountsSchema,
      questions: ChangeCountsSchema,
      thumbnail: z.boolean(),
    }),
  ),
});
export type CourseImportResult = z.infer<typeof CourseImportResultSchema>;

/** Body of the API's 422 answer when the workbook can't be imported. */
export const CourseImportRejectionSchema = z.object({
  code: z.literal('IMPORT_INVALID'),
  errors: z.array(CourseImportErrorSchema),
});

// ---- Mapping payload paths back to cells -------------------------------------------------

const COURSE_COLUMNS: Record<string, string> = {
  key: 'course_key',
  category: 'category',
  instructorEmail: 'instructor_email',
  thumbnailUrl: 'thumbnail_url',
  title: 'title',
  shortDescription: 'short_description',
  description: 'description',
  level: 'level',
  language: 'language',
  tags: 'tags',
  learnings: 'learnings',
  requirements: 'requirements',
  sequentialAccess: 'sequential',
  metaTitle: 'meta_title',
  metaDescription: 'meta_description',
  metaKeywords: 'meta_keywords',
  isFree: 'is_free',
  pricePaise: 'price_inr',
  discountPricePaise: 'discount_price_inr',
  certificateEnabled: 'certificate',
  certificateFeePaise: 'certificate_fee_inr',
};
const CHAPTER_COLUMNS: Record<string, string> = { key: 'chapter_key', title: 'chapter', description: 'chapter_description' };
const LESSON_COLUMNS: Record<string, string> = {
  key: 'lesson_key',
  title: 'lesson_title',
  description: 'lesson_description',
  kind: 'kind',
  isPreview: 'preview',
  skippable: 'skippable',
  passPercent: 'pass_percent',
  instructions: 'instructions',
  points: 'points',
  submissionKinds: 'submission_kinds',
};
const QUESTION_COLUMNS: Record<string, string> = {
  quizLessonKey: 'quiz_lesson',
  topic: 'topic',
  text: 'question',
  explanation: 'explanation',
};

type Path = readonly (string | number)[];
const at = (value: unknown, key: string | number): unknown =>
  value !== null && typeof value === 'object' ? (value as Record<string | number, unknown>)[key] : undefined;
const rowOf = (value: unknown): number | null => {
  const row = at(value, 'row');
  return typeof row === 'number' ? row : null;
};

/**
 * Turns a zod issue on the import payload into a cell reference, using the
 * `row` numbers the parser stored. Works on any payload (also a malformed one).
 */
export function importIssueToError(payload: unknown, path: Path, message: string): CourseImportError {
  if (path[0] !== 'courses' || typeof path[1] !== 'number') return { sheet: null, row: null, column: null, message };
  const course = at(at(payload, 'courses'), path[1]);
  const [, , section, index, field, subIndex, subField] = path;

  if (section === 'chapters' && typeof index === 'number') {
    const chapter = at(at(course, 'chapters'), index);
    if (field === 'lessons' && typeof subIndex === 'number') {
      const lesson = at(at(chapter, 'lessons'), subIndex);
      return { sheet: 'Curriculum', row: rowOf(lesson) ?? rowOf(chapter), column: LESSON_COLUMNS[String(subField)] ?? null, message };
    }
    return { sheet: 'Curriculum', row: rowOf(chapter), column: CHAPTER_COLUMNS[String(field)] ?? null, message };
  }
  if (section === 'questions' && typeof index === 'number') {
    const question = at(at(course, 'questions'), index);
    const row = rowOf(question);
    if (field === 'quizLessonKey') return { sheet: 'Questions', row, column: 'quiz_lesson', message };
    if (field === 'question' && subIndex === 'options') {
      const option = path[6];
      const column = typeof option === 'number' ? `option_${String.fromCharCode(97 + option)}` : /correct/i.test(message) ? 'correct' : 'option_a';
      return { sheet: 'Questions', row, column, message };
    }
    return { sheet: 'Questions', row, column: field === 'question' ? (QUESTION_COLUMNS[String(subIndex)] ?? null) : null, message };
  }
  const leaf = section === 'details' || section === 'pricing' ? index : section;
  return { sheet: 'Courses', row: rowOf(course), column: COURSE_COLUMNS[String(leaf)] ?? null, message };
}

/** Same order everywhere: sheet, row, then template column order. */
export function sortImportErrors(errors: CourseImportError[]): CourseImportError[] {
  const sheetRank = (s: CourseImportError['sheet']) => (s === null ? -1 : COURSE_IMPORT_SHEETS.indexOf(s));
  const columnRank = (e: CourseImportError) =>
    e.sheet && e.column ? (COURSE_IMPORT_COLUMNS[e.sheet] as readonly string[]).indexOf(e.column) : -1;
  return [...errors].sort(
    (a, b) => sheetRank(a.sheet) - sheetRank(b.sheet) || (a.row ?? 0) - (b.row ?? 0) || columnRank(a) - columnRank(b),
  );
}

// ---- PC-PNDT ----------------------------------------------------------------------------------

export const pcpndtMessage = (matches: string[]) =>
  `Refers to fetal sex determination (“${matches.join('”, “')}”), which the PC-PNDT Act prohibits`;

/** Every text field of the payload that mentions fetal sex determination, as cell errors. */
export function courseImportPcpndtErrors(data: CourseImport): CourseImportError[] {
  const errors: CourseImportError[] = [];
  const check = (sheet: CourseImportSheet, row: number | undefined, column: string, text: string | null | undefined) => {
    if (!text) return;
    const matches = findFetalSexDeterminationText(text);
    if (matches.length) errors.push({ sheet, row: row ?? null, column, message: pcpndtMessage(matches) });
  };
  for (const course of data.courses) {
    const d = course.details;
    check('Courses', course.row, 'title', d.title);
    check('Courses', course.row, 'short_description', d.shortDescription);
    check('Courses', course.row, 'description', d.description);
    check('Courses', course.row, 'tags', d.tags.join('\n'));
    check('Courses', course.row, 'learnings', d.learnings.join('\n'));
    check('Courses', course.row, 'requirements', d.requirements.join('\n'));
    check('Courses', course.row, 'meta_title', d.metaTitle);
    check('Courses', course.row, 'meta_description', d.metaDescription);
    check('Courses', course.row, 'meta_keywords', d.metaKeywords);
    for (const chapter of course.chapters) {
      check('Curriculum', chapter.row, 'chapter', chapter.title);
      check('Curriculum', chapter.row, 'chapter_description', chapter.description);
      for (const lesson of chapter.lessons) {
        check('Curriculum', lesson.row, 'lesson_title', lesson.title);
        check('Curriculum', lesson.row, 'lesson_description', lesson.description);
        check('Curriculum', lesson.row, 'instructions', lesson.instructions);
      }
    }
    for (const q of course.questions) {
      check('Questions', q.row, 'topic', q.question.topic);
      check('Questions', q.row, 'question', q.question.text);
      check('Questions', q.row, 'explanation', q.question.explanation);
      q.question.options.forEach((o, i) => check('Questions', q.row, `option_${String.fromCharCode(97 + i)}`, o.text));
    }
  }
  return errors;
}

// ---- Workbook parser ----------------------------------------------------------------------------

export type SheetRows = ReadonlyArray<ReadonlyArray<SheetCell>>;

/** Rows of each sheet (header row first), as read-excel-file returns them. Questions is optional. */
export interface CourseWorkbook {
  courses: SheetRows | null;
  curriculum: SheetRows | null;
  questions: SheetRows | null;
}

export interface ParsedCourseWorkbook {
  /** null while there are errors. */
  data: CourseImport | null;
  errors: CourseImportError[];
  summary: { courses: number; chapters: number; lessons: number; questions: number };
}

/** "Price (INR) *" → "price", "Lesson Title" → "lesson_title". */
const normaliseHeader = (cell: SheetCell) =>
  cellText(cell)
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

/** Accepted header spellings per column (after normaliseHeader). */
const ALIASES: Record<CourseImportSheet, Record<string, string[]>> = {
  Courses: {
    course_key: ['course_key', 'course_id', 'course_code', 'key'],
    title: ['title', 'course_title', 'course_name'],
    short_description: ['short_description', 'summary', 'subtitle'],
    description: ['description', 'long_description', 'about'],
    category: ['category', 'category_slug'],
    level: ['level', 'difficulty'],
    language: ['language', 'lang'],
    tags: ['tags', 'keywords'],
    learnings: ['learnings', 'what_you_will_learn', 'what_you_ll_learn', 'learning_outcomes', 'outcomes'],
    requirements: ['requirements', 'prerequisites'],
    sequential: ['sequential', 'sequential_access'],
    is_free: ['is_free', 'free'],
    price_inr: ['price_inr', 'price', 'price_rs'],
    discount_price_inr: ['discount_price_inr', 'discount_price', 'sale_price'],
    certificate: ['certificate', 'certificate_enabled'],
    certificate_fee_inr: ['certificate_fee_inr', 'certificate_fee'],
    thumbnail_url: ['thumbnail_url', 'thumbnail', 'image_url'],
    instructor_email: ['instructor_email', 'instructor'],
    meta_title: ['meta_title', 'seo_title'],
    meta_description: ['meta_description', 'seo_description'],
    meta_keywords: ['meta_keywords', 'seo_keywords'],
  },
  Curriculum: {
    course_key: ['course_key', 'course_id', 'course_code', 'course'],
    chapter_key: ['chapter_key', 'module_key', 'section_key'],
    chapter: ['chapter', 'chapter_title', 'module', 'section'],
    chapter_description: ['chapter_description', 'module_description', 'section_description'],
    lesson_key: ['lesson_key', 'lesson_id', 'lesson_code'],
    lesson_title: ['lesson_title', 'lesson', 'title'],
    kind: ['kind', 'type', 'lesson_type', 'lesson_kind'],
    lesson_description: ['lesson_description', 'description'],
    preview: ['preview', 'is_preview', 'free_preview'],
    skippable: ['skippable', 'optional'],
    pass_percent: ['pass_percent', 'pass_mark', 'pass'],
    instructions: ['instructions', 'assignment_instructions'],
    points: ['points', 'marks'],
    submission_kinds: ['submission_kinds', 'submission_types', 'attachments'],
  },
  Questions: {
    course_key: ['course_key', 'course_id', 'course_code', 'course'],
    quiz_lesson: ['quiz_lesson', 'quiz_lesson_key', 'lesson_key', 'quiz'],
    topic: ['topic', 'module', 'section'],
    question: ['question', 'questions', 'question_text'],
    correct: ['correct', 'answer', 'correct_answer', 'correct_option', 'answers'],
    explanation: ['explanation', 'reason', 'rationale'],
    ...Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => {
        const letter = String.fromCharCode(97 + i);
        return [`option_${letter}`, [`option_${letter}`, letter, `option_${i + 1}`, `option${letter}`, `opt_${letter}`]];
      }),
    ),
  },
};

const REQUIRED: Record<CourseImportSheet, string[]> = {
  Courses: ['course_key', 'title', 'category'],
  Curriculum: ['course_key', 'chapter', 'lesson_key', 'lesson_title', 'kind'],
  Questions: ['course_key', 'question', 'option_a', 'option_b', 'correct'],
};

const YES = new Set(['yes', 'y', 'true', '1', 'हाँ', 'हां', '✓', '✔']);
const NO = new Set(['no', 'n', 'false', '0', 'नहीं']);
const LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const;
const KINDS = ['VIDEO', 'PDF', 'QUIZ', 'ASSIGNMENT', 'IMAGING'] as const;

class SheetReader {
  private readonly columns = new Map<string, number>();
  /** Header text per column index, for PC-PNDT errors in columns the import doesn't use. */
  readonly headers: string[];

  constructor(
    readonly sheet: CourseImportSheet,
    readonly rows: SheetRows,
    private readonly errors: CourseImportError[],
  ) {
    const header = (rows[0] ?? []).map(normaliseHeader);
    this.headers = header;
    for (const [column, aliases] of Object.entries(ALIASES[sheet])) {
      const index = header.findIndex((h) => aliases.includes(h));
      if (index >= 0) this.columns.set(column, index);
    }
  }

  /** Reports required columns the header row lacks. */
  checkRequired(): boolean {
    const missing = REQUIRED[this.sheet].filter((c) => !this.columns.has(c));
    for (const column of missing) {
      this.errors.push({ sheet: this.sheet, row: 1, column, message: `The header row has no “${column}” column` });
    }
    return missing.length === 0;
  }

  has(column: string) {
    return this.columns.has(column);
  }

  /** Data rows with their Excel row number, blank rows skipped. */
  *data(): Generator<{ row: number; cells: ReadonlyArray<SheetCell> }> {
    for (let i = 1; i < this.rows.length; i++) {
      const cells = this.rows[i] ?? [];
      if (cells.some((cell) => cellText(cell) !== '')) yield { row: i + 1, cells };
    }
  }

  raw(cells: ReadonlyArray<SheetCell>, column: string): SheetCell {
    const index = this.columns.get(column);
    return index === undefined ? null : cells[index];
  }

  text(cells: ReadonlyArray<SheetCell>, column: string): string {
    return cellText(this.raw(cells, column));
  }

  optText(cells: ReadonlyArray<SheetCell>, column: string): string | null {
    return this.text(cells, column) || null;
  }

  private fail(row: number, column: string, message: string) {
    this.errors.push({ sheet: this.sheet, row, column, message });
  }

  bool(cells: ReadonlyArray<SheetCell>, row: number, column: string, fallback: boolean): boolean {
    const value = this.raw(cells, column);
    if (typeof value === 'boolean') return value;
    const text = cellText(value).toLowerCase();
    if (text === '') return fallback;
    if (YES.has(text)) return true;
    if (NO.has(text)) return false;
    this.fail(row, column, `Use “yes” or “no” (found “${cellText(value)}”)`);
    return fallback;
  }

  /** Rupees (₹25,000 / 25000 / 499.50) → paise. Blank → null. */
  paise(cells: ReadonlyArray<SheetCell>, row: number, column: string): number | null {
    const value = this.raw(cells, column);
    if (typeof value === 'number') {
      if (Number.isFinite(value) && value >= 0) return Math.round(value * 100);
    } else {
      const text = cellText(value).replace(/₹|rs\.?|inr|,|\s/gi, '');
      if (text === '') return null;
      if (/^\d+(\.\d{1,2})?$/.test(text)) return Math.round(Number(text) * 100);
    }
    this.fail(row, column, `Enter an amount in rupees, e.g. 4999 (found “${cellText(value)}”)`);
    return null;
  }

  int(cells: ReadonlyArray<SheetCell>, row: number, column: string): number | null {
    const value = this.raw(cells, column);
    if (typeof value === 'number' && Number.isInteger(value)) return value;
    const text = cellText(value).replace(/%$/, '').trim();
    if (text === '') return null;
    if (/^\d+$/.test(text)) return Number(text);
    this.fail(row, column, `Enter a whole number (found “${cellText(value)}”)`);
    return null;
  }

  oneOf<T extends string>(cells: ReadonlyArray<SheetCell>, row: number, column: string, options: readonly T[], fallback: T | null): T | null {
    const text = this.text(cells, column);
    if (text === '') {
      if (fallback === null) this.fail(row, column, `Choose one of ${options.join(', ')}`);
      return fallback;
    }
    const match = options.find((o) => o === text.toUpperCase());
    if (!match) this.fail(row, column, `Choose one of ${options.join(', ')} (found “${text}”)`);
    return match ?? fallback;
  }

  /** "a; b | c" or one item per line → ["a", "b", "c"]. */
  list(cells: ReadonlyArray<SheetCell>, column: string): string[] {
    return this.text(cells, column)
      .split(/[;|\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
  }

  /** PC-PNDT: every non-empty text cell of the sheet, including columns the import ignores. */
  scanPcpndt() {
    for (const { row, cells } of this.data()) {
      cells.forEach((cell, index) => {
        const text = cellText(cell);
        if (!text) return;
        const matches = findFetalSexDeterminationText(text);
        if (matches.length) this.fail(row, this.headers[index] || `column ${index + 1}`, pcpndtMessage(matches));
      });
    }
  }
}

/**
 * Parses the workbook into the import payload. Cell problems (a word where a
 * number belongs, an unknown kind, PC-PNDT terms, a course_key the Courses sheet
 * doesn't have) come back as errors with sheet, row and column, then the whole
 * payload is checked with `CourseImportSchema`.
 */
export function parseCourseWorkbook(workbook: CourseWorkbook): ParsedCourseWorkbook {
  const errors: CourseImportError[] = [];
  const summary = { courses: 0, chapters: 0, lessons: 0, questions: 0 };
  if (!workbook.courses || workbook.courses.length === 0) {
    errors.push({ sheet: 'Courses', row: null, column: null, message: 'The workbook has no “Courses” sheet (or it is empty)' });
  }
  if (!workbook.curriculum || workbook.curriculum.length === 0) {
    errors.push({ sheet: 'Curriculum', row: null, column: null, message: 'The workbook has no “Curriculum” sheet (or it is empty)' });
  }
  if (errors.length) return { data: null, errors, summary };

  const courses = new SheetReader('Courses', workbook.courses!, errors);
  const curriculum = new SheetReader('Curriculum', workbook.curriculum!, errors);
  const questions = workbook.questions && workbook.questions.length > 0 ? new SheetReader('Questions', workbook.questions, errors) : null;
  const readers = [courses, curriculum, ...(questions ? [questions] : [])];
  const headersOk = readers.map((r) => r.checkRequired()).every(Boolean);
  readers.forEach((r) => r.scanPcpndt());
  if (!headersOk) return { data: null, errors: sortImportErrors(errors), summary };

  type RawChapter = { key: string | null; title: string; description: string | null; row: number; lessons: Record<string, unknown>[] };
  type RawCourse = Record<string, unknown> & { chapters: RawChapter[]; questions: Record<string, unknown>[] };
  const byKey = new Map<string, RawCourse>();
  const rawCourses: RawCourse[] = [];

  // Courses
  for (const { row, cells } of courses.data()) {
    const key = courses.text(cells, 'course_key');
    if (!key) {
      errors.push({ sheet: 'Courses', row, column: 'course_key', message: 'course_key is required' });
      continue;
    }
    const price = courses.paise(cells, row, 'price_inr');
    const isFree = courses.has('is_free') && courses.text(cells, 'is_free') !== ''
      ? courses.bool(cells, row, 'is_free', true)
      : !price;
    if (isFree && price) {
      errors.push({ sheet: 'Courses', row, column: 'price_inr', message: 'is_free is “yes” but a price is given: clear one of them' });
    }
    const discount = courses.paise(cells, row, 'discount_price_inr');
    const certificate = courses.bool(cells, row, 'certificate', false);
    const certificateFee = courses.paise(cells, row, 'certificate_fee_inr');
    if (certificateFee !== null && !isFree) {
      errors.push({ sheet: 'Courses', row, column: 'certificate_fee_inr', message: 'A certificate fee is only for free courses' });
    } else if (certificateFee !== null && !certificate) {
      errors.push({ sheet: 'Courses', row, column: 'certificate_fee_inr', message: 'certificate is “no”, so there is no certificate to charge for' });
    }
    const course: RawCourse = {
      key,
      row,
      category: courses.text(cells, 'category'),
      instructorEmail: courses.optText(cells, 'instructor_email'),
      thumbnailUrl: courses.optText(cells, 'thumbnail_url'),
      details: {
        title: courses.text(cells, 'title'),
        shortDescription: courses.text(cells, 'short_description'),
        description: courses.text(cells, 'description'),
        level: courses.oneOf(cells, row, 'level', LEVELS, 'BEGINNER'),
        language: (courses.text(cells, 'language') || 'en').toLowerCase(),
        tags: courses.list(cells, 'tags'),
        learnings: courses.list(cells, 'learnings'),
        requirements: courses.list(cells, 'requirements'),
        sequentialAccess: courses.bool(cells, row, 'sequential', false),
        metaTitle: courses.optText(cells, 'meta_title'),
        metaDescription: courses.optText(cells, 'meta_description'),
        metaKeywords: courses.optText(cells, 'meta_keywords'),
      },
      pricing: {
        isFree,
        pricePaise: isFree ? 0 : (price ?? 0),
        discountPricePaise: isFree ? null : discount,
        certificateEnabled: certificate,
        certificateFeePaise: isFree && certificate ? certificateFee : null,
      },
      chapters: [],
      questions: [],
    };
    const lookup = key.toLowerCase();
    // Two rows, same key: the schema reports it; only the first gets the curriculum.
    if (!byKey.has(lookup)) byKey.set(lookup, course);
    rawCourses.push(course);
  }

  // Curriculum: rows in order; a blank chapter cell continues the previous chapter (merged cells).
  const currentChapter = new Map<RawCourse, RawChapter>();
  for (const { row, cells } of curriculum.data()) {
    const courseKey = curriculum.text(cells, 'course_key');
    const course = byKey.get(courseKey.toLowerCase());
    if (!course) {
      errors.push({
        sheet: 'Curriculum',
        row,
        column: 'course_key',
        message: courseKey ? `No course with course_key “${courseKey}” in the Courses sheet` : 'course_key is required',
      });
      continue;
    }
    const chapterTitle = curriculum.text(cells, 'chapter');
    const chapterKey = curriculum.optText(cells, 'chapter_key');
    let chapter: RawChapter | undefined;
    if (!chapterTitle && !chapterKey) {
      chapter = currentChapter.get(course);
      if (!chapter) {
        errors.push({ sheet: 'Curriculum', row, column: 'chapter', message: 'Name the chapter on the first lesson of each course' });
        continue;
      }
    } else {
      const matchKey = chapterKey ? `key:${chapterKey.toLowerCase()}` : `title:${chapterTitle.toLowerCase()}`;
      chapter = course.chapters.find((c) => (c.key ? `key:${c.key.toLowerCase()}` : `title:${c.title.toLowerCase()}`) === matchKey);
      if (chapter && chapterKey && chapterTitle && chapter.title.toLowerCase() !== chapterTitle.toLowerCase()) {
        errors.push({ sheet: 'Curriculum', row, column: 'chapter', message: `chapter_key “${chapterKey}” is already the chapter “${chapter.title}”` });
      }
      if (!chapter) {
        chapter = { key: chapterKey, title: chapterTitle, description: null, row, lessons: [] };
        course.chapters.push(chapter);
      }
      chapter.description ??= curriculum.optText(cells, 'chapter_description');
    }
    currentChapter.set(course, chapter);
    const kind = curriculum.oneOf(cells, row, 'kind', KINDS, null);
    const kinds = curriculum.list(cells, 'submission_kinds').map((k) => k.toUpperCase());
    const badKind = kinds.find((k) => k !== 'IMAGE' && k !== 'PDF');
    if (badKind) errors.push({ sheet: 'Curriculum', row, column: 'submission_kinds', message: `Use IMAGE and/or PDF (found “${badKind}”)` });
    chapter.lessons.push({
      key: curriculum.text(cells, 'lesson_key'),
      row,
      title: curriculum.text(cells, 'lesson_title'),
      description: curriculum.optText(cells, 'lesson_description'),
      kind: kind ?? 'VIDEO',
      isPreview: curriculum.bool(cells, row, 'preview', false),
      skippable: curriculum.bool(cells, row, 'skippable', false),
      passPercent: curriculum.int(cells, row, 'pass_percent'),
      instructions: curriculum.optText(cells, 'instructions'),
      points: curriculum.int(cells, row, 'points'),
      submissionKinds: [...new Set(kinds.filter((k) => k === 'IMAGE' || k === 'PDF'))],
    });
  }

  // Questions
  if (questions) {
    for (const { row, cells } of questions.data()) {
      const courseKey = questions.text(cells, 'course_key');
      const course = byKey.get(courseKey.toLowerCase());
      if (!course) {
        errors.push({
          sheet: 'Questions',
          row,
          column: 'course_key',
          message: courseKey ? `No course with course_key “${courseKey}” in the Courses sheet` : 'course_key is required',
        });
        continue;
      }
      const options = Array.from({ length: 8 }, (_, i) => ({
        letter: String.fromCharCode(97 + i),
        text: questions.text(cells, `option_${String.fromCharCode(97 + i)}`),
      })).filter((o) => o.text);
      const tokens = questions.text(cells, 'correct').toLowerCase().split(/[\s,;&/]+|and/).filter(Boolean);
      const correct = new Set(tokens.map((tok) => (/^\d+$/.test(tok) ? String.fromCharCode(96 + Number(tok)) : tok.replace(/^option_?/, ''))).filter(Boolean));
      const unknown = [...correct].find((letter) => !options.some((o) => o.letter === letter));
      if (unknown) {
        errors.push({ sheet: 'Questions', row, column: 'correct', message: `“${unknown.toUpperCase()}” is not one of this question's options` });
      }
      course.questions.push({
        row,
        quizLessonKey: questions.optText(cells, 'quiz_lesson'),
        question: {
          topic: questions.optText(cells, 'topic'),
          text: questions.text(cells, 'question'),
          explanation: questions.optText(cells, 'explanation'),
          options: options.map((o) => ({ text: o.text, isCorrect: correct.has(o.letter) })),
        },
      });
    }
  }

  summary.courses = rawCourses.length;
  summary.chapters = rawCourses.reduce((n, c) => n + c.chapters.length, 0);
  summary.lessons = rawCourses.reduce((n, c) => n + c.chapters.reduce((m, ch) => m + ch.lessons.length, 0), 0);
  summary.questions = rawCourses.reduce((n, c) => n + c.questions.length, 0);

  const payload = { courses: rawCourses };
  const parsed = CourseImportSchema.safeParse(payload);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) errors.push(importIssueToError(payload, issue.path, issue.message));
  }
  // One message per cell: a conversion error above wins over the schema's echo of it.
  const seen = new Set<string>();
  const unique = errors.filter((e) => {
    if (e.row === null || e.column === null) return true;
    const id = `${e.sheet}|${e.row}|${e.column}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return {
    data: unique.length === 0 && parsed.success ? parsed.data : null,
    errors: sortImportErrors(unique),
    summary,
  };
}
