import { type AdminImportedCourses } from '@obgyn/types';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { StatusBadge } from '../instructor/status-badge';

type Row = AdminImportedCourses['items'][number];

/** Admin: bulk-imported courses that are still drafts, for every instructor. Cards on small screens. */
export function ImportedCoursesTable({ items }: { items: Row[] }) {
  const t = useTranslations('Instructor.importedDrafts');
  const tTable = useTranslations('Instructor.reviewTable');
  const tStatus = useTranslations('Instructor.status');
  const tCommon = useTranslations('Common');
  const format = useFormatter();
  if (items.length === 0) return <p className="p-6 text-sm text-muted-foreground">{t('empty')}</p>;
  const when = (row: Row) => format.dateTime(new Date(row.updatedAt), { dateStyle: 'medium', timeStyle: 'short' });
  const course = (row: Row) => (
    <div className="flex min-w-0 flex-col">
      <Link
        href={`/instructor/courses/${row.id}`}
        aria-label={t('open', { title: row.title })}
        className="font-semibold text-foreground hover:text-primary hover:underline"
      >
        {row.title}
      </Link>
      {row.instructorName ? <span className="text-xs text-muted-foreground">{tTable('instructor', { name: row.instructorName })}</span> : null}
    </div>
  );
  return (
    <>
      <table className="hidden w-full text-left text-sm md:table">
        <thead className="border-b border-border bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">{tTable('course')}</th>
            <th scope="col" className="px-4 py-3 font-medium">{tTable('status')}</th>
            <th scope="col" className="px-4 py-3 font-medium">{t('category')}</th>
            <th scope="col" className="px-4 py-3 font-medium">{t('lessons')}</th>
            <th scope="col" className="px-4 py-3 font-medium">{t('updated')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {items.map((row) => (
            <tr key={row.id} className="align-top">
              <td className="px-4 py-3">{course(row)}</td>
              <td className="px-4 py-3"><StatusBadge status={row.status} label={tStatus(row.status)} /></td>
              <td className="px-4 py-3">{row.categoryName ?? '—'}</td>
              <td className="px-4 py-3 tabular-nums">{row.lessonCount}</td>
              <td className="px-4 py-3 text-muted-foreground">{when(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-border md:hidden">
        {items.map((row) => (
          <li key={row.id} className="flex flex-col gap-2 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              {course(row)}
              <StatusBadge status={row.status} label={tStatus(row.status)} />
            </div>
            <p className="flex flex-wrap gap-x-4 text-xs text-muted-foreground">
              {row.categoryName ? <span>{row.categoryName}</span> : null}
              <span>{tCommon('lessons', { count: row.lessonCount })}</span>
              <span>{when(row)}</span>
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
