'use client';

import {
  COURSE_IMPORT_LIMITS,
  CourseImportResultSchema,
  CourseImportRejectionSchema,
  parseCourseWorkbook,
  type CourseImport,
  type CourseImportError,
  type CourseImportResult,
  type ImportChangeCounts,
  type ParsedCourseWorkbook,
} from '@obgyn/types';
import { Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, toast } from '@obgyn/ui';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Link } from '@/i18n/navigation';
import { ApiClientError, api } from '@/lib/instructor-api';
import { COURSE_IMPORT_ACCEPT, COURSE_IMPORT_EXAMPLE_URL, COURSE_IMPORT_TEMPLATE_URL, readCourseFiles, type CourseFilesProblem } from './course-import';

type Stage =
  | { kind: 'pick' }
  | { kind: 'reading' }
  /** Problems found in the browser or by the server's dry run: nothing can be imported. */
  | { kind: 'invalid'; errors: CourseImportError[]; summary: ParsedCourseWorkbook['summary'] | null }
  | { kind: 'checking'; summary: ParsedCourseWorkbook['summary'] }
  /** Dry run passed: what the import will do. */
  | { kind: 'ready'; data: CourseImport; plan: CourseImportResult }
  | { kind: 'importing'; data: CourseImport; plan: CourseImportResult }
  | { kind: 'done'; result: CourseImportResult };

const SHOWN_ERRORS = 100;

/** The server's 422 cell errors, or null for any other failure. */
function importErrors(error: unknown): CourseImportError[] | null {
  if (!(error instanceof ApiClientError) || error.status !== 422) return null;
  const parsed = CourseImportRejectionSchema.safeParse(error.body);
  return parsed.success ? parsed.data.errors : null;
}

/**
 * Bulk course import: pick an Excel workbook (or one CSV per sheet) → it is parsed here (cell errors at once) →
 * the API checks it in a dry run and lists what will change → Import writes it all
 * in one go. Modelled on the question-bank import dialog.
 */
export function CourseImportDialog({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const t = useTranslations('Instructor.import');
  const tCommon = useTranslations('Common');
  const [stage, setStage] = useState<Stage>({ kind: 'pick' });
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (message: string) =>
    setStage({ kind: 'invalid', summary: null, errors: [{ sheet: null, row: null, column: null, message }] });

  const problemText = (problem: CourseFilesProblem): string => {
    switch (problem.kind) {
      case 'none':
        return t('chooseFile');
      case 'otherSpreadsheet':
        return t('saveAsXlsx', { name: problem.name });
      case 'unsupported':
        return t('unsupportedFile', { name: problem.name });
      case 'oneWorkbook':
        return t('oneWorkbook');
      case 'unknownCsv':
        return t('unknownCsv', { name: problem.name });
      case 'duplicateCsv':
        return t('duplicateCsv', { sheet: problem.sheet });
    }
  };

  const onFiles = async (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (files.length === 0) return;
    setError(null);
    setFileName(files.map((f) => f.name).join(', '));
    if (files.reduce((sum, f) => sum + f.size, 0) > COURSE_IMPORT_LIMITS.fileBytes) {
      fail(t('tooBig', { mb: COURSE_IMPORT_LIMITS.fileBytes / 1024 / 1024 }));
      return;
    }
    setStage({ kind: 'reading' });
    let parsed: ParsedCourseWorkbook;
    try {
      const read = await readCourseFiles(files);
      if ('problem' in read) {
        fail(problemText(read.problem));
        return;
      }
      parsed = parseCourseWorkbook(read.workbook);
    } catch {
      fail(t('unreadable'));
      return;
    }
    if (!parsed.data) {
      setStage({ kind: 'invalid', errors: parsed.errors, summary: parsed.summary });
      return;
    }
    const data = parsed.data;
    setStage({ kind: 'checking', summary: parsed.summary });
    try {
      const plan = CourseImportResultSchema.parse(await api('POST', 'instructor/courses/import?dryRun=true', data));
      setStage({ kind: 'ready', data, plan });
    } catch (e) {
      const errors = importErrors(e);
      if (errors) setStage({ kind: 'invalid', errors, summary: parsed.summary });
      else {
        setStage({ kind: 'pick' });
        setError(e instanceof ApiClientError ? (e.messageText ?? tCommon('genericError')) : tCommon('genericError'));
      }
    }
  };

  const submit = async () => {
    if (stage.kind !== 'ready') return;
    setError(null);
    setStage({ ...stage, kind: 'importing' });
    try {
      const result = CourseImportResultSchema.parse(await api('POST', 'instructor/courses/import', stage.data));
      setStage({ kind: 'done', result });
      toast.success(t('imported', { count: result.courses.length }));
      onImported();
    } catch (e) {
      const errors = importErrors(e);
      // Something changed since the dry run (e.g. a course went into review): show why.
      if (errors) setStage({ kind: 'invalid', errors, summary: null });
      else {
        setStage({ ...stage, kind: 'ready' });
        setError(e instanceof ApiClientError ? (e.messageText ?? tCommon('genericError')) : tCommon('genericError'));
      }
    }
  };

  const busy = stage.kind === 'reading' || stage.kind === 'checking' || stage.kind === 'importing';

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent keepOpenOnOutsideClick className="max-w-5xl" closeLabel={tCommon('close')} aria-describedby="course-import-intro">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
        </DialogHeader>

        {stage.kind === 'done' ? (
          <DoneView result={stage.result} onClose={onClose} />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p id="course-import-intro" className="max-w-2xl text-sm text-muted-foreground">{t('intro')}</p>
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline" size="sm">
                  <a href={COURSE_IMPORT_TEMPLATE_URL} download>
                    <Download aria-hidden className="size-4" />
                    {t('downloadTemplate')}
                  </a>
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <a href={COURSE_IMPORT_EXAMPLE_URL} download>
                    <Download aria-hidden className="size-4" />
                    {t('downloadExample')}
                  </a>
                </Button>
              </div>
            </div>

            <label
              onDragOver={(e) => {
                e.preventDefault();
                if (!busy) setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (!busy) void onFiles(e.dataTransfer.files);
              }}
              className={`flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center focus-within:ring-2 focus-within:ring-ring ${
                dragging ? 'border-primary bg-primary-light' : 'border-border hover:border-primary'
              } ${busy ? 'pointer-events-none opacity-60' : ''}`}
            >
              <FileSpreadsheet aria-hidden className="size-10 text-primary" />
              <span className="font-medium">{fileName ?? t('chooseFile')}</span>
              <span className="text-xs text-muted-foreground">{t('fileTypes', { mb: COURSE_IMPORT_LIMITS.fileBytes / 1024 / 1024 })}</span>
              <input
                type="file"
                aria-label={t('chooseFile')}
                accept={COURSE_IMPORT_ACCEPT}
                multiple
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  void onFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>

            <div aria-live="polite" className="flex max-h-[45vh] flex-col gap-3 overflow-y-auto text-sm">
              {stage.kind === 'reading' || stage.kind === 'checking' ? (
                <p className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 aria-hidden className="size-4 animate-spin" />
                  {stage.kind === 'reading' ? t('reading') : t('checking')}
                </p>
              ) : null}
              {stage.kind === 'invalid' ? <ErrorList errors={stage.errors} summary={stage.summary} /> : null}
              {stage.kind === 'ready' || stage.kind === 'importing' ? <PlanTable plan={stage.plan} /> : null}
              {error ? <p role="alert" className="text-destructive">{error}</p> : null}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={onClose} disabled={stage.kind === 'importing'}>{tCommon('cancel')}</Button>
              <Button disabled={stage.kind !== 'ready'} onClick={submit}>
                {stage.kind === 'importing'
                  ? t('importing')
                  : t('importButton', { count: stage.kind === 'ready' ? stage.plan.courses.length : 0 })}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Summary({ summary }: { summary: ParsedCourseWorkbook['summary'] }) {
  const t = useTranslations('Instructor.import');
  return <p className="text-muted-foreground">{t('summary', summary)}</p>;
}

function ErrorList({ errors, summary }: { errors: CourseImportError[]; summary: ParsedCourseWorkbook['summary'] | null }) {
  const t = useTranslations('Instructor.import');
  return (
    <div className="flex flex-col gap-2">
      {summary ? <Summary summary={summary} /> : null}
      <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">
        <p className="flex items-center gap-2 font-medium">
          <AlertTriangle aria-hidden className="size-4" />
          {t('problems', { count: errors.length })}
        </p>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-left text-xs">
          <caption className="sr-only">{t('errorsCaption')}</caption>
          <thead className="bg-muted">
            <tr>
              <th scope="col" className="px-2 py-1.5 font-semibold">{t('colSheet')}</th>
              <th scope="col" className="px-2 py-1.5 font-semibold">{t('colRow')}</th>
              <th scope="col" className="px-2 py-1.5 font-semibold">{t('colColumn')}</th>
              <th scope="col" className="px-2 py-1.5 font-semibold">{t('colProblem')}</th>
            </tr>
          </thead>
          <tbody>
            {errors.slice(0, SHOWN_ERRORS).map((e, i) => (
              <tr key={`${e.sheet}-${e.row}-${e.column}-${i}`} className="border-t border-border align-top">
                <td className="px-2 py-1.5">{e.sheet ?? t('wholeFile')}</td>
                <td className="px-2 py-1.5 tabular-nums">{e.row ?? '—'}</td>
                <td className="px-2 py-1.5 font-mono">{e.column ?? '—'}</td>
                <td className="px-2 py-1.5">{e.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {errors.length > SHOWN_ERRORS ? <p className="text-xs text-muted-foreground">{t('moreProblems', { count: errors.length - SHOWN_ERRORS })}</p> : null}
    </div>
  );
}

function Changes({ counts }: { counts: ImportChangeCounts }) {
  const t = useTranslations('Instructor.import');
  return <span className="whitespace-nowrap tabular-nums">{t('changes', counts)}</span>;
}

function PlanTable({ plan }: { plan: CourseImportResult }) {
  const t = useTranslations('Instructor.import');
  const created = plan.courses.filter((c) => c.action === 'created').length;
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2 font-medium text-success">
        <CheckCircle2 aria-hidden className="size-4" />
        {t('planReady', { created, updated: plan.courses.length - created })}
      </p>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-left text-xs">
          <caption className="sr-only">{t('planCaption')}</caption>
          <thead className="bg-muted">
            <tr>
              <th scope="col" className="px-2 py-1.5 font-semibold">{t('colCourse')}</th>
              <th scope="col" className="px-2 py-1.5 font-semibold">{t('colAction')}</th>
              <th scope="col" className="px-2 py-1.5 font-semibold">{t('colChapters')}</th>
              <th scope="col" className="px-2 py-1.5 font-semibold">{t('colLessons')}</th>
              <th scope="col" className="px-2 py-1.5 font-semibold">{t('colQuestions')}</th>
            </tr>
          </thead>
          <tbody>
            {plan.courses.map((c) => (
              <tr key={`${c.ownerName}-${c.key}`} className="border-t border-border align-top">
                <td className="px-2 py-1.5">
                  <span className="font-medium">{c.title}</span>
                  <span className="block text-muted-foreground">
                    <span className="font-mono">{c.key}</span> · {t('owner', { name: c.ownerName })}
                    {c.thumbnail ? ` · ${t('thumbnail')}` : ''}
                  </span>
                </td>
                <td className="px-2 py-1.5">
                  <span className={`rounded-full px-2 py-0.5 font-medium ${c.action === 'created' ? 'bg-primary-light text-primary' : 'bg-muted text-foreground'}`}>
                    {c.action === 'created' ? t('actionCreated') : t('actionUpdated')}
                  </span>
                </td>
                <td className="px-2 py-1.5"><Changes counts={c.chapters} /></td>
                <td className="px-2 py-1.5"><Changes counts={c.lessons} /></td>
                <td className="px-2 py-1.5"><Changes counts={c.questions} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {plan.courses.some((c) => c.lessons.removed > 0 || c.chapters.removed > 0) ? (
        <p className="text-xs text-muted-foreground">{t('trashNote')}</p>
      ) : null}
      <p className="text-xs text-muted-foreground">{t('draftNote')}</p>
    </div>
  );
}

function DoneView({ result, onClose }: { result: CourseImportResult; onClose: () => void }) {
  const t = useTranslations('Instructor.import');
  const tCommon = useTranslations('Common');
  return (
    <div className="flex flex-col gap-4" aria-live="polite">
      <p id="course-import-intro" className="flex items-center gap-2 font-medium text-success">
        <CheckCircle2 aria-hidden className="size-5" />
        {t('doneTitle', { count: result.courses.length })}
      </p>
      <ul className="flex flex-col divide-y divide-border rounded-lg border border-border text-sm">
        {result.courses.map((c) => (
          <li key={c.id ?? c.key} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span>
              <span className="font-medium">{c.title}</span>{' '}
              <span className="text-muted-foreground">({c.action === 'created' ? t('actionCreated') : t('actionUpdated')})</span>
            </span>
            {c.id ? (
              <Link href={`/instructor/courses/${c.id}`} className="font-medium text-primary hover:underline">
                {t('openCourse')}
                <span className="sr-only">: {c.title}</span>
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">{t('draftNote')}</p>
      <DialogFooter>
        <Button onClick={onClose}>{tCommon('close')}</Button>
      </DialogFooter>
    </div>
  );
}
