'use client';

import { type LiveClassSummary } from '@obgyn/types';
import { CalendarClock, CheckCircle2, ClipboardPen, Radio, Video } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { LiveStatusBadge } from './live-status';

/**
 * Live classes as cards: live now (Join), upcoming (when, and that the classroom opens once
 * the instructor starts), and recent ones with my attendance. Used on My learning, in a
 * LIVE_CLASS lesson and on the instructor's Live classes page.
 */
export function LiveClassList({ items, staff = false, showCourse = true }: { items: LiveClassSummary[]; staff?: boolean; showCourse?: boolean }) {
  const t = useTranslations('Live');
  const format = useFormatter();
  if (items.length === 0) return <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{t('noClasses')}</p>;
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {items.map((c) => {
        const open = c.status === 'LIVE' || c.status === 'SCHEDULED';
        // Registration on and not yet registered: the card leads to the form instead of the classroom.
        const mustRegister = !staff && c.registrationMode !== 'OFF' && !c.registered;
        return (
          <li key={c.id} className={`flex flex-col gap-2 surface p-4 ${c.status === 'LIVE' ? 'ring-2 ring-red-500/40' : ''}`}>
            <div className="flex flex-wrap items-center gap-2">
              <LiveStatusBadge status={c.status} label={t(`status.${c.status}`)} />
              {c.format === 'WEBINAR' ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{t('format.WEBINAR')}</span> : null}
              {showCourse ? <span className="truncate text-xs text-muted-foreground">{c.courseTitle}</span> : null}
              {!staff && c.registered && c.registrationMode !== 'OFF' ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-success"><CheckCircle2 aria-hidden className="size-3.5" />{t('registration.registeredBadge')}</span>
              ) : null}
            </div>
            <p className="font-semibold">{c.title}</p>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <CalendarClock aria-hidden className="size-4 shrink-0" />
              {format.dateTime(new Date(c.startsAt), { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              {' · '}
              {t('form.minutes', { count: c.durationMin })}
            </p>
            {c.myPercent !== undefined && c.myPercent !== null && (c.status === 'ENDED' || c.status === 'LIVE') ? (
              <p className="text-sm">{t('myAttendance', { percent: c.myPercent })}</p>
            ) : null}
            {c.status === 'CANCELLED' && c.cancelReason ? <p className="text-sm text-muted-foreground">{t('cancelledBecause', { reason: c.cancelReason })}</p> : null}
            {open && mustRegister ? (
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                <Link
                  href={`/live/${c.id}/register`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
                >
                  <ClipboardPen aria-hidden className="size-4" />
                  {t('registration.register')}
                </Link>
                <span className="text-xs text-muted-foreground">{t('registration.requiredHint')}</span>
              </div>
            ) : open ? (
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                <Link
                  href={`/live/${c.id}`}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium ${c.status === 'LIVE' ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-primary text-primary-foreground hover:bg-primary-hover'}`}
                >
                  {c.status === 'LIVE' ? <Radio aria-hidden className="size-4" /> : <Video aria-hidden className="size-4" />}
                  {c.status === 'LIVE' ? t('joinNow') : staff ? t('openClassroom') : t('openWaitingRoom')}
                </Link>
                {c.status === 'SCHEDULED' && !staff ? <span className="text-xs text-muted-foreground">{t('opensWhenStarted')}</span> : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
