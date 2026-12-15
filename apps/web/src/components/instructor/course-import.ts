import { parseCsv, type CourseWorkbook, type SheetRows } from '@obgyn/types';

/** Empty template to fill in (built by scripts/course-import-template.py). */
export const COURSE_IMPORT_TEMPLATE_URL = '/templates/course-import-template.xlsx';
/** The same workbook with two example courses filled in. */
export const COURSE_IMPORT_EXAMPLE_URL = '/templates/course-import-example.xlsx';

/** Excel files read-excel-file can open: workbook, macro-enabled workbook and the two template kinds. */
export const EXCEL_EXTENSIONS = ['.xlsx', '.xlsm', '.xltx', '.xltm'] as const;
/** One sheet per file: Courses, Curriculum and Questions saved separately. */
export const CSV_EXTENSIONS = ['.csv', '.tsv', '.txt'] as const;
/** Formats we can't read in the browser yet: the person is asked to save as .xlsx. */
const OTHER_SPREADSHEETS = ['.xls', '.xlsb', '.ods', '.numbers'] as const;

/** For the file input's accept attribute. */
export const COURSE_IMPORT_ACCEPT = [...EXCEL_EXTENSIONS, ...CSV_EXTENSIONS].join(',');

type SheetName = 'courses' | 'curriculum' | 'questions';

const extension = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot).toLowerCase();
};

/** Sheets as read-excel-file returns them; picked by name, ignoring case and spaces. */
export function workbookFromSheets(sheets: ReadonlyArray<{ sheet: string; data: SheetRows }>): CourseWorkbook {
  const find = (name: string) => sheets.find((s) => s.sheet.trim().toLowerCase() === name)?.data ?? null;
  return { courses: find('courses'), curriculum: find('curriculum'), questions: find('questions') };
}

/**
 * Which sheet a CSV holds: from its file name ("FM courses.csv", "curriculum.csv"),
 * otherwise from its header row (lesson_title → Curriculum, correct/option_a → Questions,
 * title → Courses). Null when neither tells.
 */
export function csvSheetName(fileName: string, rows: SheetRows): SheetName | null {
  const name = fileName.toLowerCase();
  const byName = (['curriculum', 'questions', 'courses'] as const).find((s) => name.includes(s));
  if (byName) return byName;
  const headers = new Set(
    (rows[0] ?? []).map((cell) => String(cell ?? '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')),
  );
  if (headers.has('lesson_title') || headers.has('lesson')) return 'curriculum';
  if (headers.has('correct') || headers.has('option_a')) return 'questions';
  if (headers.has('title') && headers.has('course_key')) return 'courses';
  return null;
}

export type CourseFilesProblem =
  | { kind: 'none' }
  | { kind: 'unsupported'; name: string }
  /** .xls / .xlsb / .ods: has to be saved as .xlsx first. */
  | { kind: 'otherSpreadsheet'; name: string }
  | { kind: 'oneWorkbook' }
  | { kind: 'unknownCsv'; name: string }
  | { kind: 'duplicateCsv'; sheet: SheetName };

export type CourseFilesResult = { workbook: CourseWorkbook } | { problem: CourseFilesProblem };

/** Builds the workbook from CSV texts, one sheet each. */
export function workbookFromCsv(files: ReadonlyArray<{ name: string; text: string }>): CourseFilesResult {
  const workbook: CourseWorkbook = { courses: null, curriculum: null, questions: null };
  for (const file of files) {
    const rows = parseCsv(file.text);
    const sheet = csvSheetName(file.name, rows);
    if (!sheet) return { problem: { kind: 'unknownCsv', name: file.name } };
    if (workbook[sheet]) return { problem: { kind: 'duplicateCsv', sheet } };
    workbook[sheet] = rows;
  }
  return { workbook };
}

/**
 * What the person picked: one Excel workbook, or one to three CSV files (one per sheet).
 * read-excel-file is loaded only when an Excel file is picked.
 */
export async function readCourseFiles(files: ReadonlyArray<File>): Promise<CourseFilesResult> {
  if (files.length === 0) return { problem: { kind: 'none' } };
  for (const file of files) {
    const ext = extension(file.name);
    if ((OTHER_SPREADSHEETS as readonly string[]).includes(ext)) return { problem: { kind: 'otherSpreadsheet', name: file.name } };
    if (![...EXCEL_EXTENSIONS, ...CSV_EXTENSIONS].includes(ext as never)) return { problem: { kind: 'unsupported', name: file.name } };
  }
  const excel = files.filter((f) => (EXCEL_EXTENSIONS as readonly string[]).includes(extension(f.name)));
  if (excel.length > 0) {
    if (files.length > 1) return { problem: { kind: 'oneWorkbook' } };
    const { default: readXlsxFile } = await import('read-excel-file/browser');
    return { workbook: workbookFromSheets(await readXlsxFile(excel[0]!)) };
  }
  return workbookFromCsv(await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() }))));
}
