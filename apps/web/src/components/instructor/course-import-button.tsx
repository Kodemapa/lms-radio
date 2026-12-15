'use client';

import { FileSpreadsheet } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { CourseImportDialog } from './course-import-dialog';

/** "Import from Excel" on the instructor and admin course pages. */
export function CourseImportButton() {
  const t = useTranslations('Instructor.import');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Refresh the course list when the dialog closes, not the moment the import finishes:
  // a refresh in flight can swallow a quick click on a course's "Open" link.
  const imported = useRef(false);
  const close = () => {
    setOpen(false);
    if (imported.current) router.refresh();
    imported.current = false;
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2.5 font-medium hover:border-primary hover:text-primary"
      >
        <FileSpreadsheet aria-hidden className="size-4" />
        {t('button')}
      </button>
      {open ? <CourseImportDialog onClose={close} onImported={() => (imported.current = true)} /> : null}
    </>
  );
}
