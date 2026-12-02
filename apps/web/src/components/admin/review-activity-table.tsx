import { type AdminReviewHistory } from '@obgyn/types';
import { History } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ReviewKindChip } from '../instructor/review-history';
import { StatusBadge } from '../instructor/status-badge';

type Row = AdminReviewHistory['items'][number];

/**
 * Admin: review activity per course — one row per course with its current status and latest
 * step; "History" opens that course's full review timeline. Cards on small screens.
 */
export function ReviewActivityTable({ items }: { items: AdminReviewHistory['items'] }) {
  const t = useTranslations('Instructor.reviewTable');
  const tx = useTranslations('Instructor.reviewHistoryExtra');
  const tHist = useTranslations('Instructor.reviewHistory');
  const tStatus = useTranslations('Instructor.status');
  const format = useFormatter();
  if (items.length === 0) return <p className="p-6 text-sm text-muted-foreground">{tHist('empty')}</p>;
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });
  const note = (row: Row) =>
    row.latest.kind === 'CHANGES_REQUESTED'
      ? row.latest.note || <span className="italic text-muted-foreground">{tx('noNote')}</span>
      : row.latest.note || '—';
  const course = (row: Row) => (
    <div className="flex min-w-0 flex-col">
      <Link
        href={`/instructor/courses/${row.course.id}/review`}
        aria-label={t('open', { title: row.course.title })}
        className="font-semibold text-foreground hover:text-primary hover:underline"
      >
        {row.course.title}
      </Link>
      {row.instructorName ? <span className="text-xs text-muted-foreground">{t('instructor', { name: row.instructorName })}</span> : null}
    </div>
  );
  const latest = (row: Row) => (
    <div className="flex flex-col items-start gap-1">
      <ReviewKindChip kind={row.latest.kind} />
      <span className="text-xs text-muted-foreground">
        {when(row.latest.createdAt)}
        {row.latest.actorName ? ` · ${tHist('by', { name: row.latest.actorName })}` : ''}
      </span>
    </div>
  );
  const history = (row: Row) => (
    <Link
      href={`/instructor/courses/${row.course.id}/review`}
      aria-label={t('historyFor', { title: row.course.title, count: row.eventCount })}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
    >
      <History aria-hidden className="size-3.5" />
      {t('history', { count: row.eventCount })}
    </Link>
  );
  return (
    <>
      <table className="hidden w-full text-left text-sm md:table">
        <thead className="border-b border-border bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">{t('course')}</th>
            <th scope="col" className="px-4 py-3 font-medium">{t('status')}</th>
            <th scope="col" className="px-4 py-3 font-medium">{t('latest')}</th>
            <th scope="col" className="w-[30%] px-4 py-3 font-medium">{t('note')}</th>
            <th scope="col" className="px-4 py-3 font-medium"><span className="sr-only">{t('historyColumn')}</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {items.map((row) => (
            <tr key={row.course.id} className="align-top">
              <td className="px-4 py-3">{course(row)}</td>
              <td className="px-4 py-3"><StatusBadge status={row.course.status} label={tStatus(row.course.status)} /></td>
              <td className="px-4 py-3">{latest(row)}</td>
              <td className="whitespace-pre-line px-4 py-3">{note(row)}</td>
              <td className="px-4 py-3 text-right">{history(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-border md:hidden">
        {items.map((row) => (
          <li key={row.course.id} className="flex flex-col gap-2 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              {course(row)}
              <StatusBadge status={row.course.status} label={tStatus(row.course.status)} />
            </div>
            {latest(row)}
            {row.latest.note || row.latest.kind === 'CHANGES_REQUESTED' ? (
              <p className="whitespace-pre-line rounded-lg bg-muted px-3 py-2 text-sm">{note(row)}</p>
            ) : null}
            <div>{history(row)}</div>
          </li>
        ))}
      </ul>
    </>
  );
}
