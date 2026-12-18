import {
  ADMIN_DEFAULT_PAGE_SIZE,
  AdminImportedCoursesSchema,
  AdminReviewHistorySchema,
  ReviewQueueItemSchema,
} from '@obgyn/types';
import { AdminPager } from '@obgyn/ui';
import { Plus } from 'lucide-react';
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server';
import { z } from 'zod';
import { CourseThumbnail } from '@/components/course/course-thumbnail';
import { CourseImportButton } from '@/components/instructor/course-import-button';
import { ReviewActions } from '@/components/instructor/review-actions';
import { ImportedCoursesTable } from '@/components/admin/imported-courses-table';
import { ReviewActivityTable } from '@/components/admin/review-activity-table';
import { Link } from '@/i18n/navigation';
import { ListPager } from '@/components/admin/list-pager';
import {
  pageWindow,
  PAGE_SIZE_OPTIONS,
  readPage,
  readPageSize,
  stringParams,
  withQuery,
} from '@/lib/admin-paging';
import { apiGet } from '@/lib/server-api';
import { requireAdmin } from '@/lib/admin-server';
import { rememberedPageSize } from '@/lib/admin-page-size';

export default async function AdminCourseReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireAdmin(locale, '/admin/courses/review');
  const [t, tCommon, tAdmin, format] = await Promise.all([
    getTranslations('Instructor'),
    getTranslations('Common'),
    getTranslations('Admin'),
    getFormatter(),
  ]);
  const raw = await searchParams;
  const pageSize = await rememberedPageSize(raw.pageSize, ADMIN_DEFAULT_PAGE_SIZE);
  // The history has its own page and size, so paging one list never resets the other.
  const historyPageSize = readPageSize(raw.historyPageSize, ADMIN_DEFAULT_PAGE_SIZE);
  const historyPage = readPage(raw.historyPage);
  const [queue, imported, history] = await Promise.all([
    apiGet('/admin/courses/review', z.array(ReviewQueueItemSchema), { auth: true }),
    apiGet(
      `/admin/courses/imported?page=${readPage(raw.importedPage)}&pageSize=${ADMIN_DEFAULT_PAGE_SIZE}`,
      AdminImportedCoursesSchema,
      { auth: true },
    ),
    apiGet(
      `/admin/courses/review/history?page=${historyPage}&pageSize=${historyPageSize}`,
      AdminReviewHistorySchema,
      { auth: true },
    ),
  ]);
  const page = pageWindow(queue.length, readPage(raw.page), pageSize);
  const visible = queue.slice(page.offset, page.offset + pageSize);

  const importedWindow = pageWindow(imported.total, imported.page, imported.pageSize);
  const importedHref = (target: number) =>
    withQuery(`/${locale}/admin/courses/review`, {
      ...stringParams({
        page: raw.page as string | undefined,
        pageSize: raw.pageSize as string | undefined,
        historyPage: raw.historyPage as string | undefined,
        historyPageSize: raw.historyPageSize as string | undefined,
      }),
      importedPage: target,
    });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold md:text-3xl">{t('reviewTitle')}</h1>
          <p className="text-muted-foreground">{t('reviewIntro')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {/* Admins can import courses for any instructor (instructor_email column). */}
          <CourseImportButton />
          {/* An admin who creates a course owns it and edits it in the course editor. */}
          <Link
            href="/instructor/courses/new"
            className="flex items-center gap-2 rounded-full bg-primary px-4 py-2.5 font-medium text-primary-foreground hover:bg-primary-hover"
          >
            <Plus aria-hidden className="size-4" />
            {tAdmin('createCourse')}
          </Link>
        </div>
      </div>
      {queue.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">
          {t('reviewEmpty')}
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {visible.map((course) => (
            <li
              key={course.id}
              className="grid gap-4 rounded-2xl border border-border bg-card p-4 md:grid-cols-[200px_1fr]"
            >
              <CourseThumbnail
                assetId={course.thumbnailAssetId}
                title={course.title}
                seed={course.slug}
              />
              <div className="flex flex-col gap-2">
                <Link
                  href={`/instructor/courses/${course.id}`}
                  className="text-lg font-semibold hover:text-primary"
                >
                  {course.title}
                </Link>
                <p className="text-sm text-muted-foreground">{course.shortDescription}</p>
                <p className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
                  {course.instructor ? (
                    <span>{tCommon('by', { name: course.instructor.displayName })}</span>
                  ) : null}
                  {course.category ? <span>{course.category.name}</span> : null}
                  <span>{tCommon('lessons', { count: course.lessonCount })}</span>
                  {course.submittedAt ? (
                    <span>
                      {t('submittedOn', {
                        date: format.dateTime(new Date(course.submittedAt), {
                          dateStyle: 'medium',
                        }),
                      })}
                    </span>
                  ) : null}
                </p>
                <ReviewActions
                  approvePath={`admin/courses/${course.id}/publish`}
                  rejectPath={`admin/courses/${course.id}/reject`}
                  approveLabel={t('publish')}
                  rejectLabel={t('reject')}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      {queue.length > 0 ? (
        <ListPager
          locale={locale}
          path="/admin/courses/review"
          total={queue.length}
          page={page.page}
          pageSize={pageSize}
        />
      ) : null}
      <section aria-labelledby="imported-courses" className="flex flex-col gap-4">
        <div>
          <h2 id="imported-courses" className="text-xl font-semibold">
            {t('importedDrafts.title')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('importedDrafts.intro')}</p>
        </div>
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <ImportedCoursesTable items={imported.items} />
        </div>
        {importedWindow.totalPages > 1 ? (
          <AdminPager
            ariaLabel={t('importedDrafts.title')}
            summary={tAdmin('pageRange', {
              start: importedWindow.start,
              end: importedWindow.end,
              total: imported.total,
            })}
            page={importedWindow.page}
            totalPages={importedWindow.totalPages}
            previousHref={
              importedWindow.page > 1 ? importedHref(importedWindow.page - 1) : undefined
            }
            nextHref={
              importedWindow.page < importedWindow.totalPages
                ? importedHref(importedWindow.page + 1)
                : undefined
            }
            previousLabel={tCommon('previous')}
            nextLabel={tCommon('next')}
          />
        ) : null}
      </section>
      <section aria-labelledby="review-activity" className="flex flex-col gap-4">
        <div>
          <h2 id="review-activity" className="text-xl font-semibold">
            {t('recentActivity')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('recentActivityIntro')}</p>
        </div>
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <ReviewActivityTable items={history.items} />
        </div>
        {history.total > PAGE_SIZE_OPTIONS[0]!
          ? (() => {
              const win = pageWindow(history.total, history.page, historyPageSize);
              const path = `/${locale}/admin/courses/review`;
              const keep = {
                page: raw.page as string | undefined,
                pageSize: raw.pageSize as string | undefined,
                importedPage: raw.importedPage as string | undefined,
                historyPageSize,
              };
              return (
                <AdminPager
                  ariaLabel={t('recentActivity')}
                  summary={tAdmin('pageRange', {
                    start: win.start,
                    end: win.end,
                    total: history.total,
                  })}
                  page={win.page}
                  totalPages={win.totalPages}
                  previousHref={
                    win.page > 1
                      ? withQuery(path, { ...keep, historyPage: win.page - 1 })
                      : undefined
                  }
                  nextHref={
                    win.page < win.totalPages
                      ? withQuery(path, { ...keep, historyPage: win.page + 1 })
                      : undefined
                  }
                  previousLabel={tCommon('previous')}
                  nextLabel={tCommon('next')}
                  pageSize={{
                    action: path,
                    name: 'historyPageSize',
                    value: historyPageSize,
                    options: PAGE_SIZE_OPTIONS,
                    label: tAdmin('rowsPerPage'),
                    params: stringParams({ page: keep.page, pageSize: keep.pageSize, importedPage: keep.importedPage }),
                  }}
                />
              );
            })()
          : null}
      </section>
    </div>
  );
}
