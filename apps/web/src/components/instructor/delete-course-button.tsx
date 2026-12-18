'use client';

import { Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useRouter as useLocaleRouter } from '@/i18n/navigation';
import { useState } from 'react';
import { api } from '@/lib/instructor-api';
import { ConfirmDialog } from './confirm-dialog';

/**
 * Deletes a draft course with no students (the API checks both). `variant="button"` is the
 * labelled button in the course editor, which goes back to My courses afterwards.
 */
export function DeleteCourseButton({
  id,
  title,
  variant = 'icon',
}: {
  id: string;
  title: string;
  variant?: 'icon' | 'button';
}) {
  const t = useTranslations('Instructor');
  const tCommon = useTranslations('Common');
  const router = useRouter();
  const localeRouter = useLocaleRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      {variant === 'button' ? (
        <button
          type="button"
          className="inline-flex w-fit items-center gap-2 rounded-full border border-destructive/40 bg-card px-4 py-2 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          onClick={() => setOpen(true)}
        >
          <Trash2 aria-hidden className="size-4" />
          {t('deleteCourse')}
        </button>
      ) : (
        <button
          type="button"
          aria-label={`${tCommon('delete')}: ${title}`}
          title={`${tCommon('delete')}: ${title}`}
          className="inline-flex size-9 items-center justify-center rounded-full border border-border bg-card text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          onClick={() => setOpen(true)}
        >
          <Trash2 aria-hidden className="size-4" />
        </button>
      )}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('deleteConfirmTitle')}
        body={t('deleteConfirmBody', { title })}
        confirmLabel={t('deleteCourse')}
        successMessage={tCommon('toast.courseDeleted')}
        onConfirm={async () => {
          await api('DELETE', `instructor/courses/${id}`);
          if (variant === 'button') localeRouter.replace('/instructor/courses');
          else router.refresh();
        }}
      />
    </>
  );
}
