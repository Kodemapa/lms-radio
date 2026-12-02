'use client';

import { LiveRegistrationsReportSchema, type LiveRegistrationsReport } from '@obgyn/types';
import { Button, toast } from '@obgyn/ui';
import { Download, Link2, Loader2 } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { api } from '@/lib/instructor-api';

/** Instructor: who registered for a class, their answers, CSV export and the link to share. */
export function RegistrationsTable({ liveClassId }: { liveClassId: string }) {
  const t = useTranslations('Live.registration.staff');
  const tCommon = useTranslations('Common');
  const format = useFormatter();
  const locale = useLocale();
  const [report, setReport] = useState<LiveRegistrationsReport | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api('GET', `instructor/live-classes/${liveClassId}/registrations`)
      .then((data) => !cancelled && setReport(LiveRegistrationsReportSchema.parse(data)))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [liveClassId]);

  const copyLink = async () => {
    const link = `${window.location.origin}/${locale}/live/${liveClassId}/register`;
    try {
      await navigator.clipboard.writeText(link);
      toast.success(t('linkCopied'));
    } catch {
      toast.info(link);
    }
  };

  if (failed)
    return (
      <p role="alert" className="text-sm text-destructive">
        {tCommon('genericError')}
      </p>
    );
  if (!report) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 aria-hidden className="size-4 animate-spin" />
        {tCommon('loading')}
      </p>
    );
  }

  const { liveClass, fields, rows } = report;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {liveClass.registrationCapacity
            ? t('countWithCapacity', {
                count: rows.length,
                capacity: liveClass.registrationCapacity,
              })
            : t('count', { count: rows.length })}
          {' · '}
          {t(`mode.${liveClass.registrationMode}`)}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void copyLink()}>
            <Link2 aria-hidden className="size-4" />
            {t('copyLink')}
          </Button>
          {rows.length ? (
            <a
              href={`/api/proxy/instructor/live-classes/${liveClassId}/registrations/export`}
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted"
            >
              <Download aria-hidden className="size-4" />
              {t('csv')}
            </a>
          ) : null}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          {t('empty')}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">{t('caption', { title: liveClass.title })}</caption>
            <thead className="border-b border-border text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 pr-3 font-medium">
                  {t('name')}
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  {t('email')}
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  {t('enrolled')}
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  {t('registeredAt')}
                </th>
                {fields.map((f) => (
                  <th key={f.key} scope="col" className="py-2 pr-3 font-medium">
                    {f.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.userId} className="border-b border-border/60 align-top">
                  <th scope="row" className="py-2 pr-3 font-medium">
                    {r.displayName}
                  </th>
                  <td className="py-2 pr-3 text-muted-foreground">{r.email ?? '—'}</td>
                  <td className="py-2 pr-3">{r.enrolled ? t('yes') : t('no')}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    {format.dateTime(new Date(r.registeredAt), {
                      day: 'numeric',
                      month: 'short',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </td>
                  {fields.map((f) => (
                    <td
                      key={f.key}
                      className="max-w-[16rem] py-2 pr-3 whitespace-pre-line break-words"
                    >
                      {r.answers[f.key] ?? '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
