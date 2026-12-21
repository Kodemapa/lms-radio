'use client';

import {
  LIVE_FORMATS,
  LIVE_LIMITS,
  LIVE_ZOOM_LINK_MAX,
  LiveClassInputSchema,
  LiveClassSummarySchema,
  parseZoomLink,
  ZoomLinkInfoSchema,
  type LiveClassSummary,
  type LiveFormat,
  type ZoomLinkInfo,
} from '@obgyn/types';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Select, Textarea, toast } from '@obgyn/ui';
import { CheckCircle2, Link2, TriangleAlert } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { api, ApiClientError } from '@/lib/instructor-api';
import { fromLocalInput, toLocalInput } from '@/lib/live';
import { DateTimeField } from './date-time-field';
import { draftFrom, registrationInput, RegistrationSettings } from './registration-settings';

const DURATIONS = [30, 45, 60, 90, 120, 180];

/** The next quarter hour at least 10 minutes away, for a new class. */
function defaultStart(): string {
  const d = new Date(Date.now() + 10 * 60_000);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  return d.toISOString();
}

export function errorMessage(t: (key: string) => string, error: unknown, fallback: string): string {
  const code = error instanceof ApiClientError ? error.body?.code : undefined;
  const known = [
    'START_IN_PAST', 'PCPNDT_BLOCKED', 'LESSON_NOT_LIVE_CLASS', 'CLASS_LIVE', 'CLASS_CLOSED', 'CLASS_NOT_LIVE', 'ZOOM_UNAVAILABLE', 'ZOOM_NOT_CONFIGURED',
    'ZOOM_NO_HOST_FREE', 'ZOOM_NO_SUITABLE_HOST', 'ZOOM_HOST_BUSY', 'ZOOM_HOST_MISSING', 'ZOOM_AVAILABILITY_UNVERIFIED', 'ZOOM_HOST_RECURRING_NO_TIME', 'ZOOM_LINK_INVALID', 'ZOOM_LINK_REQUIRED', 'ZOOM_LINK_NOT_FOUND', 'ZOOM_REGISTRATION_ON', 'ZOOM_AUTH_REQUIRED', 'ZOOM_FORMAT_CHANGED', 'ZOOM_ACCOUNT_MISSING', 'LIVE_APP_REQUIRED', 'ZOOM_NOT_OURS', 'ZOOM_MEETING_GONE', 'QUIZ_EMPTY', 'QUIZ_IS_EXAM', 'TOO_FAST', 'QUIZ_CLOSED', 'ALREADY_SUBMITTED',
  ];
  return code && known.includes(code) ? t(`errors.${code}`) : fallback;
}

/**
 * Schedule a new live class or edit / reschedule one. The instructor creates the meeting or
 * webinar in Zoom and pastes its link; "Check link" reads it from Zoom (nothing in Zoom is
 * changed) and fills in the title, time, length and type. Times are entered in the
 * instructor's own time zone and stored as UTC.
 */
export function ScheduleDialog({
  courseId,
  existing,
  liveLessons,
  open,
  onOpenChange,
  onSaved,
}: {
  courseId: string;
  existing: LiveClassSummary | null;
  /** LIVE_CLASS lessons of the curriculum the class can complete. */
  liveLessons: { id: string; title: string }[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (saved: LiveClassSummary) => void;
}) {
  const t = useTranslations('Live');
  const tCommon = useTranslations('Common');
  const format = useFormatter();
  const [zoomLink, setZoomLink] = useState(existing?.zoomLink ?? '');
  const [linkInfo, setLinkInfo] = useState<ZoomLinkInfo | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [title, setTitle] = useState(existing?.title ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [startsAt, setStartsAt] = useState(() => toLocalInput(existing?.startsAt ?? defaultStart()));
  const [durationMin, setDurationMin] = useState(existing?.durationMin ?? 60);
  const [classFormat, setClassFormat] = useState<LiveFormat>(existing?.format ?? 'MEETING');
  const [lessonId, setLessonId] = useState(existing?.lessonId ?? '');
  const [completionPercent, setCompletionPercent] = useState(existing?.completionPercent ?? LIVE_LIMITS.defaultCompletionPercent);
  const [registration, setRegistration] = useState(() => draftFrom(existing));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const live = existing?.status === 'LIVE';
  const linkChanged = zoomLink.trim() !== (existing?.zoomLink ?? '');

  /** Read the pasted link from Zoom and fill the form with what Zoom says. */
  const checkLink = async () => {
    setLinkError(null);
    setLinkInfo(null);
    if (!parseZoomLink(zoomLink)) {
      setLinkError(t('errors.ZOOM_LINK_INVALID'));
      return;
    }
    setChecking(true);
    try {
      const info = ZoomLinkInfoSchema.parse(await api('POST', `instructor/courses/${courseId}/live-classes/zoom-link`, { zoomLink: zoomLink.trim() }));
      setLinkInfo(info);
      if (info.topic && !title.trim()) setTitle(info.topic.slice(0, LIVE_LIMITS.titleMax));
      if (!existing) setClassFormat(info.format);
      if (info.startsAt && new Date(info.startsAt).getTime() > Date.now() && !live) setStartsAt(toLocalInput(info.startsAt));
      if (info.durationMin && info.durationMin >= LIVE_LIMITS.durationMinMin && info.durationMin <= LIVE_LIMITS.durationMinMax) setDurationMin(info.durationMin);
    } catch (err) {
      setLinkError(errorMessage(t, err, tCommon('genericError')));
    } finally {
      setChecking(false);
    }
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const iso = fromLocalInput(startsAt);
    const parsed = LiveClassInputSchema.safeParse({
      // New classes always send the link; edits only when it changed.
      ...(zoomLink.trim() && (!existing || linkChanged) ? { zoomLink: zoomLink.trim() } : {}),
      title,
      description: description.trim() || null,
      startsAt: iso ?? '',
      durationMin,
      // Meeting or webinar is chosen once, when scheduling (the host is booked for it).
      ...(existing ? {} : { format: classFormat }),
      lessonId: lessonId || null,
      completionPercent,
      ...registrationInput(registration),
    });
    if (!parsed.success) {
      const registrationIssue = parsed.error.issues.some((i) => String(i.path[0]).startsWith('registration'));
      const linkIssue = parsed.error.issues.some((i) => i.path[0] === 'zoomLink');
      setError(linkIssue ? t('errors.ZOOM_LINK_INVALID') : registrationIssue ? t('registration.settings.invalid') : t('form.invalid'));
      return;
    }
    setPending(true);
    try {
      const { registrationMode, registrationFields, registrationCapacity, registrationClosesAt } = parsed.data;
      const body = live
        ? { ...(parsed.data.zoomLink ? { zoomLink: parsed.data.zoomLink } : {}), title: parsed.data.title, description: parsed.data.description, durationMin, lessonId: parsed.data.lessonId, completionPercent, registrationMode, registrationFields, registrationCapacity, registrationClosesAt }
        : parsed.data;
      const saved = LiveClassSummarySchema.parse(
        existing ? await api('PATCH', `instructor/live-classes/${existing.id}`, body) : await api('POST', `instructor/courses/${courseId}/live-classes`, body),
      );
      toast.success(existing ? t('toast.updated') : t('toast.scheduled'));
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(t, err, tCommon('genericError')));
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={tCommon('close')} keepOpenOnOutsideClick className="max-h-[90dvh] max-w-xl overflow-y-auto">
        <form onSubmit={save} className="flex flex-col gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>{existing ? t('form.editTitle') : t('form.newTitle')}</DialogTitle>
            <DialogDescription>{t('form.intro')}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="live-zoom-link">{t('form.zoomLink')}</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="live-zoom-link"
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://us06web.zoom.us/j/…"
                value={zoomLink}
                maxLength={LIVE_ZOOM_LINK_MAX}
                disabled={live}
                aria-describedby="live-zoom-link-hint"
                aria-invalid={linkError ? true : undefined}
                onChange={(e) => {
                  setZoomLink(e.target.value);
                  setLinkInfo(null);
                  setLinkError(null);
                }}
              />
              <Button type="button" variant="outline" className="shrink-0" disabled={checking || live || !zoomLink.trim()} onClick={() => void checkLink()}>
                <Link2 aria-hidden className="size-4" />
                {checking ? t('form.checkingLink') : t('form.checkLink')}
              </Button>
            </div>
            <p id="live-zoom-link-hint" className="text-xs text-muted-foreground">{t('form.zoomLinkHint')}</p>
            {linkError ? <p role="alert" className="text-sm text-destructive">{linkError}</p> : null}
            {linkInfo ? (
              <div role="status" className="flex flex-col gap-1 rounded-xl border border-border bg-muted/40 p-3 text-sm">
                <p className="flex items-center gap-2 font-medium">
                  <CheckCircle2 aria-hidden className="size-4 text-green-600 dark:text-green-400" />
                  {linkInfo.mock ? t('form.linkMock') : t('form.linkFound', { format: t(`format.${linkInfo.format}`), account: linkInfo.account ?? '' })}
                </p>
                {linkInfo.topic ? <p className="text-muted-foreground">{linkInfo.topic}</p> : null}
                {linkInfo.startsAt ? (
                  <p className="text-muted-foreground">
                    {t('form.linkZoomTime', { when: format.dateTime(new Date(linkInfo.startsAt), { dateStyle: 'medium', timeStyle: 'short' }) })}
                  </p>
                ) : null}
                {linkInfo.warnings.map((w) => (
                  <p key={w} className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
                    <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                    {t(`form.linkWarnings.${w}`)}
                  </p>
                ))}
              </div>
            ) : null}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="live-title">{t('form.title')}</Label>
            <Input id="live-title" value={title} maxLength={LIVE_LIMITS.titleMax} required onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="live-description">{t('form.description')}</Label>
            <Textarea id="live-description" rows={3} value={description} maxLength={LIVE_LIMITS.descriptionMax} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor="live-start">{t('form.startsAt')}</Label>
              <DateTimeField id="live-start" value={startsAt} disabled={live} describedBy="live-start-zone" onChange={setStartsAt} />
              <p id="live-start-zone" className="text-xs text-muted-foreground">{t('form.timezone', { zone: Intl.DateTimeFormat().resolvedOptions().timeZone })}</p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="live-duration">{t('form.duration')}</Label>
              <Select id="live-duration" value={durationMin} onChange={(e) => setDurationMin(Number(e.target.value))}>
                {[...new Set([...DURATIONS, durationMin])].sort((a, b) => a - b).map((m) => (
                  <option key={m} value={m}>{t('form.minutes', { count: m })}</option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="live-format">{t('form.format')}</Label>
            <Select id="live-format" value={classFormat} disabled={!!existing || (linkInfo !== null && !linkInfo.mock)} onChange={(e) => setClassFormat(e.target.value as LiveFormat)}>
              {LIVE_FORMATS.map((f) => (
                <option key={f} value={f}>{t(`format.${f}`)}</option>
              ))}
            </Select>
            <p className="text-xs text-muted-foreground">{existing ? t('form.formatFixed') : linkInfo && !linkInfo.mock ? t('form.formatFromZoom') : t(`form.formatHint.${classFormat}`)}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="live-lesson">{t('form.lesson')}</Label>
              <Select id="live-lesson" value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
                <option value="">{t('form.noLesson')}</option>
                {liveLessons.map((l) => (
                  <option key={l.id} value={l.id}>{l.title}</option>
                ))}
              </Select>
              <p className="text-xs text-muted-foreground">{liveLessons.length ? t('form.lessonHint') : t('form.noLiveLessons')}</p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="live-completion">{t('form.completion')}</Label>
              <Input
                id="live-completion"
                type="number"
                min={1}
                max={100}
                value={completionPercent}
                disabled={!lessonId}
                onChange={(e) => setCompletionPercent(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
              />
              <p className="text-xs text-muted-foreground">{t('form.completionHint')}</p>
            </div>
          </div>
          <RegistrationSettings value={registration} onChange={setRegistration} />
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{tCommon('cancel')}</Button>
            <Button type="submit" disabled={pending}>{pending ? t('form.saving') : existing ? t('form.save') : t('form.schedule')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
