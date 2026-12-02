'use client';

import {
  LiveRegistrationInfoSchema,
  validateApplicationAnswers,
  type LiveRegistrationField,
  type LiveRegistrationInfo,
} from '@obgyn/types';
import { Button, Input, Label, Select, Textarea, toast } from '@obgyn/ui';
import { CalendarClock, CheckCircle2, Clock, Users, Video } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/instructor/confirm-dialog';
import { Link } from '@/i18n/navigation';
import { api, ApiClientError } from '@/lib/instructor-api';
import { LiveStatusBadge } from './live-status';

type Answers = Record<string, string>;

const toStrings = (answers: Record<string, string | number> | undefined): Answers =>
  Object.fromEntries(Object.entries(answers ?? {}).map(([k, v]) => [k, String(v)]));

/**
 * LMS-13: register for a live class (or update my answers / cancel). The questions are the
 * instructor's; the same checks run here and on the server (validateApplicationAnswers).
 */
export function RegistrationForm({
  initial,
  displayName,
}: {
  initial: LiveRegistrationInfo;
  displayName: string;
}) {
  const t = useTranslations('Live.registration');
  const tLive = useTranslations('Live');
  const tCommon = useTranslations('Common');
  const format = useFormatter();
  const [info, setInfo] = useState(initial);
  const [answers, setAnswers] = useState<Answers>(() => toStrings(initial.registration?.answers));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [editing, setEditing] = useState(!initial.registration);
  const [pending, setPending] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const cls = info.liveClass;
  const registered = !!info.registration;
  const canSubmit = info.block === null;
  const when = format.dateTime(new Date(cls.startsAt), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  });

  const fieldError = (code: string) =>
    t(
      `fieldErrors.${['REQUIRED', 'NUMBER', 'TOO_LONG', 'OPTION', 'PCPNDT'].includes(code) ? code : 'INVALID'}`,
    );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const checked = validateApplicationAnswers(info.fields, answers);
    setErrors(checked.errors);
    if (Object.keys(checked.errors).length) return;
    setPending(true);
    try {
      const next = LiveRegistrationInfoSchema.parse(
        await api('PUT', `learn/live-classes/${cls.id}/registration`, { answers: checked.answers }),
      );
      toast.success(registered ? t('updated') : t('registered'));
      setInfo(next);
      setAnswers(toStrings(next.registration?.answers));
      setEditing(false);
    } catch (error) {
      const body =
        error instanceof ApiClientError
          ? (error.body as { code?: string; errors?: Record<string, string> } | null)
          : null;
      if (body?.code === 'INVALID_ANSWERS' && body.errors) setErrors(body.errors);
      else
        setFormError(
          body?.code && t.has(`block.${body.code}`)
            ? t(`block.${body.code}`)
            : tCommon('genericError'),
        );
    } finally {
      setPending(false);
    }
  };

  const cancel = async () => {
    setPending(true);
    try {
      await api('DELETE', `learn/live-classes/${cls.id}/registration`);
      setInfo(
        LiveRegistrationInfoSchema.parse(
          await api('GET', `learn/live-classes/${cls.id}/registration`),
        ),
      );
      setAnswers({});
      setEditing(true);
      toast.success(t('cancelled'));
    } catch {
      toast.error(tCommon('genericError'));
    } finally {
      setPending(false);
      setConfirmCancel(false);
    }
  };

  const control = (field: LiveRegistrationField) => {
    const id = `reg-${field.key}`;
    const common = {
      id,
      required: field.required,
      disabled: pending,
      'aria-invalid': !!errors[field.key],
      'aria-describedby':
        [field.helpText ? `${id}-hint` : '', errors[field.key] ? `${id}-error` : '']
          .join(' ')
          .trim() || undefined,
      value: answers[field.key] ?? '',
    };
    const set = (value: string) => setAnswers((a) => ({ ...a, [field.key]: value }));
    if (field.type === 'LONG_TEXT')
      return (
        <Textarea {...common} rows={4} maxLength={3000} onChange={(e) => set(e.target.value)} />
      );
    if (field.type === 'SELECT') {
      return (
        <Select {...common} onChange={(e) => set(e.target.value)}>
          <option value="">{t('choose')}</option>
          {field.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </Select>
      );
    }
    return (
      <Input
        {...common}
        type={field.type === 'NUMBER' ? 'number' : 'text'}
        inputMode={field.type === 'NUMBER' ? 'decimal' : undefined}
        maxLength={field.type === 'TEXT' ? 300 : undefined}
        onChange={(e) => set(e.target.value)}
      />
    );
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8">
      <section className="surface flex flex-col gap-3 p-6">
        <div className="flex flex-wrap items-center gap-2">
          <LiveStatusBadge status={cls.status} label={tLive(`status.${cls.status}`)} />
          <span className="text-xs text-muted-foreground">{cls.courseTitle}</span>
        </div>
        <h1 className="text-2xl font-semibold">{cls.title}</h1>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CalendarClock aria-hidden className="size-4 shrink-0" />
          {when} · {tLive('form.minutes', { count: cls.durationMin })}
        </p>
        {cls.hostName ? (
          <p className="text-sm text-muted-foreground">{t('host', { name: cls.hostName })}</p>
        ) : null}
        {cls.description ? <p className="whitespace-pre-line text-sm">{cls.description}</p> : null}
        <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
          {info.seatsLeft !== null ? (
            <span className="flex items-center gap-1.5">
              <Users aria-hidden className="size-4" />
              {t('seatsLeft', { count: info.seatsLeft })}
            </span>
          ) : null}
          {cls.registrationClosesAt ? (
            <span className="flex items-center gap-1.5">
              <Clock aria-hidden className="size-4" />
              {t('closesAt', {
                when: format.dateTime(new Date(cls.registrationClosesAt), {
                  day: 'numeric',
                  month: 'short',
                  hour: 'numeric',
                  minute: '2-digit',
                }),
              })}
            </span>
          ) : null}
        </div>
      </section>

      {registered ? (
        <section
          className="flex flex-col gap-3 rounded-2xl border border-success/40 bg-success/10 p-5"
          aria-live="polite"
        >
          <p className="flex items-center gap-2 font-semibold">
            <CheckCircle2 aria-hidden className="size-5 text-success" />
            {t('youAreRegistered')}
          </p>
          <p className="text-sm text-muted-foreground">{t('registeredHint')}</p>
          <div className="flex flex-wrap gap-2">
            {cls.status === 'SCHEDULED' || cls.status === 'LIVE' ? (
              <Link
                href={`/live/${cls.id}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
              >
                <Video aria-hidden className="size-4" />
                {cls.status === 'LIVE' ? tLive('joinNow') : tLive('openWaitingRoom')}
              </Link>
            ) : null}
            {!editing && canSubmit && info.fields.length ? (
              <Button variant="outline" onClick={() => setEditing(true)}>
                {t('editAnswers')}
              </Button>
            ) : null}
            {cls.status === 'SCHEDULED' ? (
              <Button
                variant="ghost"
                className="text-destructive"
                onClick={() => setConfirmCancel(true)}
              >
                {t('cancel')}
              </Button>
            ) : null}
          </div>
        </section>
      ) : info.block === 'NOT_REQUIRED' ? (
        <p className="surface p-5 text-sm">
          {t('block.NOT_REQUIRED')}{' '}
          <Link href={`/live/${cls.id}`} className="font-medium text-primary underline">
            {tLive('openWaitingRoom')}
          </Link>
        </p>
      ) : info.block ? (
        <p role="status" className="surface p-5 text-sm">
          {t(`block.${info.block}`)}{' '}
          {info.block === 'NOT_ENROLLED' ? (
            <Link
              href={`/courses/${cls.courseSlug}`}
              className="font-medium text-primary underline"
            >
              {t('viewCourse')}
            </Link>
          ) : null}
        </p>
      ) : null}

      {editing && canSubmit ? (
        <form onSubmit={submit} noValidate className="surface flex flex-col gap-5 p-6">
          <div>
            <h2 className="text-lg font-semibold">
              {registered ? t('editTitle') : t('formTitle')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t('registeringAs', { name: displayName })}
            </p>
          </div>
          {info.fields.map((field) => (
            <div key={field.key} className="flex flex-col gap-2">
              <Label htmlFor={`reg-${field.key}`}>
                {field.label}
                {field.required ? (
                  <span aria-hidden className="text-destructive">
                    {' '}
                    *
                  </span>
                ) : (
                  <span className="text-muted-foreground"> {t('optional')}</span>
                )}
              </Label>
              {control(field)}
              {field.helpText ? (
                <p id={`reg-${field.key}-hint`} className="text-xs text-muted-foreground">
                  {field.helpText}
                </p>
              ) : null}
              {errors[field.key] ? (
                <p id={`reg-${field.key}-error`} className="text-sm text-destructive">
                  {fieldError(errors[field.key]!)}
                </p>
              ) : null}
            </div>
          ))}
          {formError ? (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? t('saving') : registered ? t('saveAnswers') : t('submit')}
            </Button>
            {registered ? (
              <Button type="button" variant="outline" onClick={() => setEditing(false)}>
                {tCommon('cancel')}
              </Button>
            ) : null}
          </div>
        </form>
      ) : null}

      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title={t('cancelTitle')}
        body={t('cancelBody')}
        confirmLabel={t('cancelConfirm')}
        onConfirm={cancel}
      />
    </div>
  );
}
