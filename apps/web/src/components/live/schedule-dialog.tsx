'use client';

import { LIVE_LIMITS, LiveClassInputSchema, LiveClassSummarySchema, type LiveClassSummary } from '@obgyn/types';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Select, Textarea, toast } from '@obgyn/ui';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { api, ApiClientError } from '@/lib/instructor-api';
import { fromLocalInput, toLocalInput } from '@/lib/live';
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
  const known = ['START_IN_PAST', 'PCPNDT_BLOCKED', 'LESSON_NOT_LIVE_CLASS', 'CLASS_LIVE', 'CLASS_CLOSED', 'CLASS_NOT_LIVE', 'ZOOM_UNAVAILABLE', 'ZOOM_NOT_CONFIGURED', 'QUIZ_EMPTY', 'QUIZ_IS_EXAM', 'TOO_FAST', 'QUIZ_CLOSED', 'ALREADY_SUBMITTED'];
  return code && known.includes(code) ? t(`errors.${code}`) : fallback;
}

/**
 * Schedule a new live class or edit / reschedule one. Times are entered in the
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
  const [title, setTitle] = useState(existing?.title ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [startsAt, setStartsAt] = useState(() => toLocalInput(existing?.startsAt ?? defaultStart()));
  const [durationMin, setDurationMin] = useState(existing?.durationMin ?? 60);
  const [lessonId, setLessonId] = useState(existing?.lessonId ?? '');
  const [completionPercent, setCompletionPercent] = useState(existing?.completionPercent ?? LIVE_LIMITS.defaultCompletionPercent);
  const [registration, setRegistration] = useState(() => draftFrom(existing));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const live = existing?.status === 'LIVE';

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const iso = fromLocalInput(startsAt);
    const parsed = LiveClassInputSchema.safeParse({
      title,
      description: description.trim() || null,
      startsAt: iso ?? '',
      durationMin,
      lessonId: lessonId || null,
      completionPercent,
      ...registrationInput(registration),
    });
    if (!parsed.success) {
      const registrationIssue = parsed.error.issues.some((i) => String(i.path[0]).startsWith('registration'));
      setError(registrationIssue ? t('registration.settings.invalid') : t('form.invalid'));
      return;
    }
    setPending(true);
    try {
      const { registrationMode, registrationFields, registrationCapacity, registrationClosesAt } = parsed.data;
      const body = live
        ? { title: parsed.data.title, description: parsed.data.description, durationMin, lessonId: parsed.data.lessonId, completionPercent, registrationMode, registrationFields, registrationCapacity, registrationClosesAt }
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
            <Label htmlFor="live-title">{t('form.title')}</Label>
            <Input id="live-title" value={title} maxLength={LIVE_LIMITS.titleMax} required onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="live-description">{t('form.description')}</Label>
            <Textarea id="live-description" rows={3} value={description} maxLength={LIVE_LIMITS.descriptionMax} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="live-start">{t('form.startsAt')}</Label>
              <Input id="live-start" type="datetime-local" value={startsAt} disabled={live} required onChange={(e) => setStartsAt(e.target.value)} />
              <p className="text-xs text-muted-foreground">{t('form.timezone', { zone: Intl.DateTimeFormat().resolvedOptions().timeZone })}</p>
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
