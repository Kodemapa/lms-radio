import { describe, expect, it } from 'vitest';
import {
  COURSE_IMPORT_COLUMNS,
  CourseImportSchema,
  courseImportPcpndtErrors,
  importIssueToError,
  parseCourseWorkbook,
  type CourseWorkbook,
} from './course-import.js';

type Row = Record<string, unknown>;

/** Builds sheet rows from objects, using the template's column order. */
function sheet(columns: readonly string[], rows: Row[]): unknown[][] {
  return [[...columns], ...rows.map((row) => columns.map((c) => row[c] ?? null))];
}

const course = (extra: Row = {}): Row => ({
  course_key: 'FM01',
  title: 'Certificate Course in Fetal Medicine',
  short_description: 'First-trimester screening to anomaly scans, step by step.',
  description: 'A twelve-week course.',
  category: 'fetal-medicine',
  level: 'Intermediate',
  language: 'en',
  tags: 'NT; anomaly scan | Doppler',
  learnings: 'Measure NT\nClassify anomalies',
  requirements: 'MBBS',
  is_free: 'no',
  price_inr: '₹25,000',
  discount_price_inr: 19999,
  certificate: 'yes',
  ...extra,
});

const lesson = (extra: Row = {}): Row => ({
  course_key: 'FM01',
  chapter: 'First trimester',
  lesson_key: 'L01',
  lesson_title: 'NT measurement basics',
  kind: 'video',
  preview: 'yes',
  ...extra,
});

function workbook({
  courses = [course()],
  curriculum = [lesson(), lesson({ chapter: '', lesson_key: 'Q1', lesson_title: 'Module 1 quiz', kind: 'QUIZ', preview: '', pass_percent: '60%' })],
  questions = [] as Row[],
} = {}): CourseWorkbook {
  return {
    courses: sheet(COURSE_IMPORT_COLUMNS.Courses, courses),
    curriculum: sheet(COURSE_IMPORT_COLUMNS.Curriculum, curriculum),
    questions: questions.length ? sheet(COURSE_IMPORT_COLUMNS.Questions, questions) : null,
  };
}

const question = (extra: Row = {}): Row => ({
  course_key: 'fm01',
  quiz_lesson: 'q1',
  topic: 'First trimester',
  question: 'NT is measured when CRL is:',
  option_a: '45–84 mm',
  option_b: '20–40 mm',
  option_c: '85–100 mm',
  correct: 'A',
  explanation: 'ISUOG guideline.',
  ...extra,
});

describe('parseCourseWorkbook', () => {
  it('turns a valid workbook into the import payload', () => {
    const parsed = parseCourseWorkbook(workbook({ questions: [question(), question({ question: 'Pick two', correct: 'a, 3', quiz_lesson: '' })] }));
    expect(parsed.errors).toEqual([]);
    expect(parsed.summary).toEqual({ courses: 1, chapters: 1, lessons: 2, questions: 2 });
    const [c] = parsed.data!.courses;
    expect(c!.key).toBe('fm01');
    expect(c!.row).toBe(2);
    expect(c!.details).toMatchObject({
      level: 'INTERMEDIATE',
      tags: ['NT', 'anomaly scan', 'Doppler'],
      learnings: ['Measure NT', 'Classify anomalies'],
      requirements: ['MBBS'],
      sequentialAccess: false,
    });
    // ₹ → paise
    expect(c!.pricing).toEqual({ isFree: false, pricePaise: 2_500_000, discountPricePaise: 1_999_900, certificateEnabled: true, certificateFeePaise: null });
    // Blank chapter cell continues the chapter above.
    expect(c!.chapters).toHaveLength(1);
    expect(c!.chapters[0]!.key).toBeNull();
    expect(c!.chapters[0]!.lessons.map((l) => [l.key, l.kind, l.isPreview, l.passPercent, l.row])).toEqual([
      ['l01', 'VIDEO', true, null, 2],
      ['q1', 'QUIZ', false, 60, 3],
    ]);
    expect(c!.questions[0]).toMatchObject({ quizLessonKey: 'q1', row: 2 });
    expect(c!.questions[1]!.question.options.map((o) => o.isCorrect)).toEqual([true, false, true]);
  });

  it('accepts other header spellings and treats a course without a price as free', () => {
    const rows = [
      ['Course Key', 'Course Title *', 'Category', 'Price (INR)'],
      ['B1', 'Basics of obstetric ultrasound', 'Ultrasound', ''],
    ];
    const curriculum = [
      ['Course', 'Module', 'Lesson Key', 'Lesson', 'Type'],
      ['B1', 'Intro', 'b1-1', 'Welcome', 'PDF'],
    ];
    const parsed = parseCourseWorkbook({ courses: rows, curriculum, questions: null });
    expect(parsed.errors).toEqual([]);
    expect(parsed.data!.courses[0]!.pricing).toMatchObject({ isFree: true, pricePaise: 0, discountPricePaise: null });
    expect(parsed.data!.courses[0]!.details.language).toBe('en');
  });

  it('groups lessons by chapter_key and reports a key reused for another title', () => {
    const parsed = parseCourseWorkbook(
      workbook({
        curriculum: [
          lesson({ chapter_key: 'ch1', chapter: 'First trimester' }),
          lesson({ chapter_key: 'CH1', chapter: '', lesson_key: 'L02' }),
          lesson({ chapter_key: 'ch1', chapter: 'Second trimester', lesson_key: 'L03' }),
        ],
      }),
    );
    expect(parsed.errors).toEqual([{ sheet: 'Curriculum', row: 4, column: 'chapter', message: 'chapter_key “ch1” is already the chapter “First trimester”' }]);
    expect(parsed.summary.chapters).toBe(1);
  });

  it('reports cell errors with sheet, row and column', () => {
    const parsed = parseCourseWorkbook(
      workbook({
        courses: [course({ price_inr: 'twenty', level: 'expert', sequential: 'maybe', title: 'Tiny' })],
        curriculum: [lesson({ kind: 'podcast' }), lesson({ course_key: 'XX', lesson_key: 'L09' }), lesson({ lesson_key: 'l01', pass_percent: 'high' })],
        questions: [question({ correct: 'E' }), question({ quiz_lesson: 'L01' })],
      }),
    );
    expect(parsed.data).toBeNull();
    expect(parsed.errors).toEqual(
      expect.arrayContaining([
        { sheet: 'Courses', row: 2, column: 'title', message: 'Title must be at least 5 characters' },
        { sheet: 'Courses', row: 2, column: 'level', message: 'Choose one of BEGINNER, INTERMEDIATE, ADVANCED (found “expert”)' },
        { sheet: 'Courses', row: 2, column: 'sequential', message: 'Use “yes” or “no” (found “maybe”)' },
        { sheet: 'Courses', row: 2, column: 'price_inr', message: 'Enter an amount in rupees, e.g. 4999 (found “twenty”)' },
        { sheet: 'Curriculum', row: 2, column: 'kind', message: 'Choose one of VIDEO, PDF, QUIZ, ASSIGNMENT, IMAGING (found “podcast”)' },
        { sheet: 'Curriculum', row: 3, column: 'course_key', message: 'No course with course_key “XX” in the Courses sheet' },
        { sheet: 'Curriculum', row: 4, column: 'pass_percent', message: 'Enter a whole number (found “high”)' },
        { sheet: 'Curriculum', row: 4, column: 'lesson_key', message: 'lesson_key “l01” is used twice in this course' },
        { sheet: 'Questions', row: 2, column: 'correct', message: '“E” is not one of this question\'s options' },
        { sheet: 'Questions', row: 3, column: 'quiz_lesson', message: 'Lesson “l01” is a VIDEO lesson, not a QUIZ' },
      ]),
    );
    // Sorted by sheet, then row.
    const order = parsed.errors.map((e) => e.sheet);
    expect(order.indexOf('Questions')).toBeGreaterThan(order.lastIndexOf('Courses'));
  });

  it('only allows a certificate fee on free courses with a certificate', () => {
    const paid = parseCourseWorkbook(workbook({ courses: [course({ certificate_fee_inr: 500 })] }));
    expect(paid.errors).toEqual([{ sheet: 'Courses', row: 2, column: 'certificate_fee_inr', message: 'A certificate fee is only for free courses' }]);
    const free = parseCourseWorkbook(workbook({ courses: [course({ is_free: 'yes', price_inr: '', discount_price_inr: '', certificate_fee_inr: 499.5 })] }));
    expect(free.errors).toEqual([]);
    expect(free.data!.courses[0]!.pricing).toMatchObject({ isFree: true, certificateEnabled: true, certificateFeePaise: 49_950 });
  });

  it('runs the PC-PNDT scan on every cell, including columns it does not import', () => {
    const rows = sheet([...COURSE_IMPORT_COLUMNS.Courses, 'notes'], [course({ notes: 'Covers fetal sex determination' })]);
    const parsed = parseCourseWorkbook({ ...workbook({ questions: [question({ option_b: 'It is a boy' })] }), courses: rows });
    expect(parsed.data).toBeNull();
    expect(parsed.errors.map((e) => [e.sheet, e.row, e.column])).toEqual([
      ['Courses', 2, 'notes'],
      ['Questions', 2, 'option_b'],
    ]);
    expect(parsed.errors[0]!.message).toMatch(/PC-PNDT/);
  });

  it('reports missing sheets and required columns', () => {
    expect(parseCourseWorkbook({ courses: null, curriculum: [], questions: null }).errors).toHaveLength(2);
    const parsed = parseCourseWorkbook({ ...workbook(), curriculum: [['course_key', 'lesson_title']] });
    expect(parsed.errors.map((e) => e.column)).toEqual(['chapter', 'lesson_key', 'kind']);
  });

  it('rejects files over the lesson limit', () => {
    const curriculum = Array.from({ length: 2001 }, (_, i) => lesson({ lesson_key: `L${i}` }));
    const parsed = parseCourseWorkbook(workbook({ curriculum }));
    expect(parsed.errors).toEqual([{ sheet: null, row: null, column: null, message: 'At most 2000 lessons per file (this file has 2001)' }]);
  });
});

describe('CourseImportSchema on the server side', () => {
  it('maps issues in a posted payload back to cells', () => {
    const { data } = parseCourseWorkbook(workbook());
    const payload = JSON.parse(JSON.stringify(data));
    payload.courses[0].chapters[0].lessons[1].kind = 'LIVE';
    payload.courses[0].thumbnailUrl = 'http://example.com/a.png';
    const result = CourseImportSchema.safeParse(payload);
    expect(result.success).toBe(false);
    const errors = result.error!.issues.map((i) => importIssueToError(payload, i.path, i.message));
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sheet: 'Curriculum', row: 3, column: 'kind' }),
        { sheet: 'Courses', row: 2, column: 'thumbnail_url', message: 'Thumbnail URL must start with https://' },
      ]),
    );
  });

  it('finds PC-PNDT terms in a payload that skipped the parser', () => {
    const { data } = parseCourseWorkbook(workbook());
    data!.courses[0]!.chapters[0]!.lessons[0]!.description = 'Gender reveal on ultrasound';
    expect(courseImportPcpndtErrors(data!)).toEqual([
      expect.objectContaining({ sheet: 'Curriculum', row: 2, column: 'lesson_description' }),
    ]);
  });
});
