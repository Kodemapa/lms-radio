'use client';

import { LiveAttendanceReportSchema, type LiveAttendanceReport } from '@obgyn/types';
import { Download, Loader2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { bffFetch } from '@/lib/client-fetch';

/**
 * Attendance and live quiz scores for one class. `refreshMs` re-reads it while the class is
 * live (the classroom's People panel); the course tab reads it once.
 */
export function AttendanceTable({ liveClassId, refreshMs }: { liveClassId: string; refreshMs?: number }) {
  const t = useTranslations('Live.attendance');
  const tCommon = useTranslations('Common');
  const format = useFormatter();
  const [report, setReport] = useState<LiveAttendanceReport | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await bffFetch(`/api/proxy/instructor/live-classes/${liveClassId}/attendance`);
      if (!res.ok) throw new Error(String(res.status));
      setReport(LiveAttendanceReportSchema.parse(await res.json()));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [liveClassId]);

  useEffect(() => {
    void load();
    if (!refreshMs) return;
    const timer = window.setInterval(() => void load(), refreshMs);
    return () => window.clearInterval(timer);
  }, [load, refreshMs]);

  if (!report) {
    return failed ? (
      <p role="alert" className="text-sm text-destructive">{tCommon('genericError')}</p>
    ) : (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 aria-hidden className="size-4 animate-spin" />
        {tCommon('loading')}
      </p>
    );
  }

  const attended = report.rows.filter((r) => r.durationSec > 0).length;
  const time = (iso: string | null) => (iso ? format.dateTime(new Date(iso), { hour: 'numeric', minute: '2-digit' }) : '—');

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-muted-foreground">
          {t('summary', { attended, enrolled: report.enrolledCount, minutes: Math.round(report.classDurationSec / 60) })}
        </p>
        <a
          href={`/api/proxy/instructor/live-classes/${liveClassId}/attendance/export`}
          className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:border-primary hover:text-primary"
        >
          <Download aria-hidden className="size-3.5" />
          {t('csv')}
        </a>
      </div>
      {report.rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{t('caption')}</caption>
            <thead className="bg-muted/60 text-xs uppercase text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2">{t('learner')}</th>
                <th scope="col" className="px-3 py-2">{t('joined')}</th>
                <th scope="col" className="px-3 py-2">{t('left')}</th>
                <th scope="col" className="px-3 py-2 text-end">{t('minutes')}</th>
                <th scope="col" className="px-3 py-2 text-end">{t('percent')}</th>
                {report.quizzes.map((q, i) => (
                  <th key={q.launchId} scope="col" className="px-3 py-2 text-end" title={q.title}>{t('quizN', { n: i + 1 })}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.rows.map((r) => (
                <tr key={r.userId} className="border-t border-border">
                  <th scope="row" className="px-3 py-2 font-medium">
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className={`size-2 shrink-0 rounded-full ${r.present ? 'bg-green-600' : r.durationSec > 0 ? 'bg-muted-foreground/50' : 'border border-border'}`}
                      />
                      {r.displayName}
                      {r.present ? <span className="sr-only">{t('presentNow')}</span> : null}
                    </span>
                  </th>
                  <td className="px-3 py-2 tabular-nums">{time(r.firstJoinAt)}</td>
                  <td className="px-3 py-2 tabular-nums">{r.present ? t('stillHere') : time(r.lastLeaveAt)}</td>
                  <td className="px-3 py-2 text-end tabular-nums">{Math.round(r.durationSec / 60)}</td>
                  <td className="px-3 py-2 text-end tabular-nums">{r.percent}%</td>
                  {r.quizScores.map((s, i) => (
                    <td key={report.quizzes[i]!.launchId} className="px-3 py-2 text-end tabular-nums">{s === null ? '—' : `${s}%`}</td>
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
