'use client';

import { LiveClassListSchema, type InstructorCourse, type LiveClassSummary } from '@obgyn/types';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Label, Textarea, toast } from '@obgyn/ui';
import { CalendarPlus, ClipboardList, ExternalLink, Loader2, Pencil, Users, XCircle } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/instructor-api';
import { AttendanceTable } from './attendance-table';
import { RegistrationsTable } from './registrations-table';
import { LiveStatusBadge } from './live-status';
import { errorMessage, ScheduleDialog } from './schedule-dialog';

/**
 * Course editor → Live classes: schedule, reschedule, cancel, open the classroom and read
 * attendance. Editors schedule; graders can see the list and attendance.
 */
export function LiveClassesTab({ course, canEdit }: { course: InstructorCourse; canEdit: boolean }) {
  const t = useTranslations('Live');
  const tCommon = useTranslations('Common');
  const format = useFormatter();
  const [items, setItems] = useState<LiveClassSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<{ existing: LiveClassSummary | null } | null>(null);
  const [cancelling, setCancelling] = useState<LiveClassSummary | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [attendanceFor, setAttendanceFor] = useState<LiveClassSummary | null>(null);
  const [registrationsFor, setRegistrationsFor] = useState<LiveClassSummary | null>(null);

  const liveLessons = useMemo(
    () => course.chapters.flatMap((c) => c.lessons.filter((l) => l.kind === 'LIVE_CLASS').map((l) => ({ id: l.id, title: `${c.title} · ${l.title}` }))),
    [course.chapters],
  );

  const load = useCallback(async () => {
    try {
      setItems(LiveClassListSchema.parse(await api('GET', `instructor/courses/${course.id}/live-classes`)).items);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [course.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const cancel = async () => {
    if (!cancelling) return;
    setBusy(true);
    try {
      await api('POST', `instructor/live-classes/${cancelling.id}/cancel`, { reason: reason.trim() || undefined });
      toast.success(t('toast.cancelled'));
      setCancelling(null);
      setReason('');
      await load();
    } catch (error) {
      toast.error(errorMessage(t, error, tCommon('genericError')));
    } finally {
      setBusy(false);
    }
  };

  const upcoming = (items ?? []).filter((c) => c.status === 'SCHEDULED' || c.status === 'LIVE').sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const past = (items ?? []).filter((c) => c.status === 'ENDED' || c.status === 'CANCELLED');
  const when = (c: LiveClassSummary) =>
    format.dateTime(new Date(c.startsAt), { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  const row = (c: LiveClassSummary) => (
    <li key={c.id} className="flex flex-col gap-3 surface p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <LiveStatusBadge status={c.status} label={t(`status.${c.status}`)} />
          {c.provider === 'MOCK' ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">{t('mockBadge')}</span> : null}
          {c.format === 'WEBINAR' ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{t('format.WEBINAR')}</span> : null}
        </div>
        <p className="truncate font-semibold">{c.title}</p>
        <p className="text-sm text-muted-foreground">
          {when(c)} · {t('form.minutes', { count: c.durationMin })}
          {c.lessonTitle ? ` · ${t('linkedLesson', { title: c.lessonTitle })}` : ''}
          {c.zoomHost ? ` · ${t('zoomHost', { host: c.zoomHost })}` : ''}
        </p>
        {c.status === 'CANCELLED' && c.cancelReason ? <p className="text-sm text-muted-foreground">{t('cancelledBecause', { reason: c.cancelReason })}</p> : null}
        {c.registrationMode !== 'OFF' ? (
          <p className="text-xs text-muted-foreground">
            {t(`registration.staff.mode.${c.registrationMode}`)}
            {' · '}
            {c.registrationCapacity
              ? t('registration.staff.countWithCapacity', { count: c.registrationCount ?? 0, capacity: c.registrationCapacity })
              : t('registration.staff.count', { count: c.registrationCount ?? 0 })}
          </p>
        ) : null}
        {c.attendeeCount !== undefined && (c.status === 'LIVE' || c.status === 'ENDED') ? (
          <p className="text-xs text-muted-foreground">{t('counts', { attendees: c.attendeeCount, open: c.openQuestionCount ?? 0 })}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {c.status === 'SCHEDULED' || c.status === 'LIVE' ? (
          <Link href={`/live/${c.id}`} className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover">
            <ExternalLink aria-hidden className="size-4" />
            {c.status === 'LIVE' ? t('openLive') : t('openClassroom')}
          </Link>
        ) : null}
        {c.registrationMode !== 'OFF' ? (
          <Button variant="outline" size="sm" onClick={() => setRegistrationsFor(c)}>
            <ClipboardList aria-hidden className="size-4" />
            {t('registration.staff.open')}
          </Button>
        ) : null}
        {c.status !== 'SCHEDULED' && c.status !== 'CANCELLED' ? (
          <Button variant="outline" size="sm" onClick={() => setAttendanceFor(c)}>
            <Users aria-hidden className="size-4" />
            {t('attendance.open')}
          </Button>
        ) : null}
        {canEdit && (c.status === 'SCHEDULED' || c.status === 'LIVE') ? (
          <Button variant="outline" size="sm" onClick={() => setEditing({ existing: c })}>
            <Pencil aria-hidden className="size-4" />
            {c.status === 'LIVE' ? t('edit') : t('reschedule')}
          </Button>
        ) : null}
        {canEdit && c.status === 'SCHEDULED' ? (
          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setCancelling(c)}>
            <XCircle aria-hidden className="size-4" />
            {t('cancel')}
          </Button>
        ) : null}
      </div>
    </li>
  );

  return (
    <div className="mt-6 flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="text-xl font-semibold">{t('tabTitle')}</h2>
          <p className="text-sm text-muted-foreground">{t('tabIntro')}</p>
        </div>
        {canEdit ? (
          <Button onClick={() => setEditing({ existing: null })}>
            <CalendarPlus aria-hidden className="size-4" />
            {t('schedule')}
          </Button>
        ) : null}
      </div>

      {items === null ? (
        failed ? (
          <p role="alert" className="text-sm text-destructive">{tCommon('genericError')}</p>
        ) : (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden className="size-4 animate-spin" />{tCommon('loading')}</p>
        )
      ) : (
        <>
          <section aria-labelledby="live-upcoming" className="flex flex-col gap-3">
            <h3 id="live-upcoming" className="font-semibold">{t('upcoming')}</h3>
            {upcoming.length ? <ul className="flex flex-col gap-3">{upcoming.map(row)}</ul> : <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{t('noUpcoming')}</p>}
          </section>
          {past.length ? (
            <section aria-labelledby="live-past" className="flex flex-col gap-3">
              <h3 id="live-past" className="font-semibold">{t('past')}</h3>
              <ul className="flex flex-col gap-3">{past.map(row)}</ul>
            </section>
          ) : null}
        </>
      )}

      {editing ? (
        <ScheduleDialog
          key={editing.existing?.id ?? 'new'}
          courseId={course.id}
          existing={editing.existing}
          liveLessons={liveLessons}
          open
          onOpenChange={(open) => !open && setEditing(null)}
          onSaved={() => void load()}
        />
      ) : null}

      <Dialog open={!!cancelling} onOpenChange={(open) => !open && setCancelling(null)}>
        <DialogContent closeLabel={tCommon('close')}>
          <DialogHeader>
            <DialogTitle>{t('cancelTitle')}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{t('cancelBody')}</p>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cancel-reason">{t('cancelReason')}</Label>
            <Textarea id="cancel-reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCancelling(null)}>{tCommon('back')}</Button>
            <Button variant="destructive" disabled={busy} onClick={() => void cancel()}>{t('cancelConfirm')}</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!registrationsFor} onOpenChange={(open) => !open && setRegistrationsFor(null)}>
        <DialogContent closeLabel={tCommon('close')} className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>{t('registration.staff.title', { title: registrationsFor?.title ?? '' })}</DialogTitle>
          </DialogHeader>
          {registrationsFor ? <RegistrationsTable liveClassId={registrationsFor.id} /> : null}
        </DialogContent>
      </Dialog>

      <Dialog open={!!attendanceFor} onOpenChange={(open) => !open && setAttendanceFor(null)}>
        <DialogContent closeLabel={tCommon('close')} className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>{t('attendance.title', { title: attendanceFor?.title ?? '' })}</DialogTitle>
          </DialogHeader>
          {attendanceFor ? <AttendanceTable liveClassId={attendanceFor.id} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
