import { COURSE_IMPORT_COLUMNS, parseCourseWorkbook } from '@obgyn/types';
import path from 'node:path';
import readXlsxFile from 'read-excel-file/node';
import { describe, expect, it } from 'vitest';
import { csvSheetName, readCourseFiles, workbookFromCsv, workbookFromSheets } from './course-import';

const TEMPLATE = path.resolve(__dirname, '../../../public/templates/course-import-template.xlsx');
const EXAMPLE = path.resolve(__dirname, '../../../public/templates/course-import-example.xlsx');

describe('course import template', () => {
  it.each([TEMPLATE, EXAMPLE])('has the parser’s sheets and columns, in order (%s)', async (file) => {
    const sheets = await readXlsxFile(file);
    expect(sheets.map((s) => s.sheet)).toEqual(['Instructions', 'Courses', 'Curriculum', 'Questions']);
    const workbook = workbookFromSheets(sheets);
    expect(workbook.courses![0]).toEqual([...COURSE_IMPORT_COLUMNS.Courses]);
    expect(workbook.curriculum![0]).toEqual([...COURSE_IMPORT_COLUMNS.Curriculum]);
    expect(workbook.questions![0]).toEqual([...COURSE_IMPORT_COLUMNS.Questions]);
  });

  it('template has headers only, no example rows', async () => {
    const workbook = workbookFromSheets(await readXlsxFile(TEMPLATE));
    expect([workbook.courses!.length, workbook.curriculum!.length, workbook.questions!.length]).toEqual([1, 1, 1]);
  });

  it('example rows parse without problems', async () => {
    const parsed = parseCourseWorkbook(workbookFromSheets(await readXlsxFile(EXAMPLE)));
    expect(parsed.errors).toEqual([]);
    expect(parsed.summary).toEqual({ courses: 2, chapters: 3, lessons: 7, questions: 3 });
    const [fm01] = parsed.data!.courses;
    expect(fm01!.pricing).toMatchObject({ isFree: false, pricePaise: 2_500_000, discountPricePaise: 1_999_900 });
    expect(fm01!.chapters.map((c) => c.key)).toEqual(['ft', 'st']);
    expect(fm01!.chapters[1]!.lessons[1]).toMatchObject({ kind: 'ASSIGNMENT', points: 10, submissionKinds: ['IMAGE', 'PDF'] });
  });

  it('finds sheets by name whatever their order or case', () => {
    const workbook = workbookFromSheets([
      { sheet: ' questions ', data: [['q']] },
      { sheet: 'COURSES', data: [['c']] },
    ]);
    expect(workbook).toEqual({ courses: [['c']], curriculum: null, questions: [['q']] });
  });

  it('reads the same courses from one CSV per sheet', async () => {
    const sheets = await readXlsxFile(EXAMPLE);
    const toCsv = (rows: ReadonlyArray<ReadonlyArray<unknown>>) =>
      rows
        .map((r) => r.map((c) => (c === null ? '' : `"${String(c).replace(/"/g, '""')}"`)).join(','))
        .join('\r\n');
    const csv = (name: string, file: string) => ({ name: file, text: '\uFEFF' + toCsv(sheets.find((s) => s.sheet === name)!.data) });
    // Names say nothing for two of them: those are recognised by their header row.
    const read = workbookFromCsv([csv('Questions', 'qs.csv'), csv('Courses', 'Courses.csv'), csv('Curriculum', 'sheet2.csv')]);
    expect('workbook' in read).toBe(true);
    const parsed = parseCourseWorkbook((read as { workbook: Parameters<typeof parseCourseWorkbook>[0] }).workbook);
    expect(parsed.errors).toEqual([]);
    expect(parsed.summary).toEqual({ courses: 2, chapters: 3, lessons: 7, questions: 3 });
  });

  it('says which CSV it can’t place, and refuses two of the same sheet', () => {
    expect(csvSheetName('export.csv', [['foo', 'bar']])).toBeNull();
    expect(workbookFromCsv([{ name: 'a.csv', text: 'foo,bar' }])).toEqual({ problem: { kind: 'unknownCsv', name: 'a.csv' } });
    expect(
      workbookFromCsv([
        { name: 'courses.csv', text: 'course_key,title' },
        { name: 'more courses.csv', text: 'course_key,title' },
      ]),
    ).toEqual({ problem: { kind: 'duplicateCsv', sheet: 'courses' } });
  });

  it('asks for old and other spreadsheet formats to be saved as .xlsx, and one workbook at a time', async () => {
    const file = (name: string) => new File(['x'], name);
    expect(await readCourseFiles([file('old.XLS')])).toEqual({ problem: { kind: 'otherSpreadsheet', name: 'old.XLS' } });
    expect(await readCourseFiles([file('calc.ods')])).toEqual({ problem: { kind: 'otherSpreadsheet', name: 'calc.ods' } });
    expect(await readCourseFiles([file('notes.docx')])).toEqual({ problem: { kind: 'unsupported', name: 'notes.docx' } });
    expect(await readCourseFiles([file('a.xlsx'), file('b.csv')])).toEqual({ problem: { kind: 'oneWorkbook' } });
  });
});
