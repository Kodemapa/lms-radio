'use client';

import {
  InstructorApplicationInputSchema,
  STANDARD_APPLICATION_FIELD_REQUIRED,
  missingStandardAnswers,
  validateApplicationAnswers,
  type ApplicationField,
  type InstructorApplication,
  type StandardApplicationField,
  type StandardApplicationFieldKey,
} from '@obgyn/types';
import { Button, Input, Label, Select, Textarea, toast } from '@obgyn/ui';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { bffFetch } from '@/lib/client-fetch';
import { RequiredLabel } from '@/components/admin/required-label';

type Values = Record<StandardApplicationFieldKey, string>;

export function ApplicationForm({
  initial,
  fields,
  standard,
}: {
  initial: InstructorApplication | null;
  fields: ApplicationField[];
  /** The built-in questions as an admin configured them (Admin → Application form fields). */
  standard: StandardApplicationField[];
}) {
  const t = useTranslations('BecomeInstructor');
  const tCommon = useTranslations('Common');
  const router = useRouter();
  const [values, setValues] = useState<Values>({
    headline: initial?.headline ?? '',
    qualifications: initial?.qualifications ?? '',
    experienceYears: initial?.experienceYears === null || initial?.experienceYears === undefined ? '' : String(initial.experienceYears),
    registrationNumber: initial?.registrationNumber ?? '',
    bio: initial?.bio ?? '',
  });
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((field) => [field.key, String(initial?.answers[field.key] ?? '')])),
  );
  const [errors, setErrors] = useState<Partial<Record<StandardApplicationFieldKey, string>>>({});
  const [answerErrors, setAnswerErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const settings = new Map(standard.map((field) => [field.key, field]));
  const shown = (key: StandardApplicationFieldKey) => !settings.get(key)?.hidden;
  const isRequired = (key: StandardApplicationFieldKey) =>
    settings.get(key)?.required ?? STANDARD_APPLICATION_FIELD_REQUIRED[key];
  const labelOf = (key: StandardApplicationFieldKey) => settings.get(key)?.label ?? t(key);
  const hintOf = (key: StandardApplicationFieldKey) =>
    settings.get(key)?.helpText ?? (key === 'bio' ? t('bioHint') : undefined);
  const fieldError = (code: string) => (code === 'REQUIRED' ? t('fieldErrors.REQUIRED') : code);

  const set = (key: StandardApplicationFieldKey) => (event: { target: { value: string } }) => {
    setValues((current) => ({ ...current, [key]: event.target.value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    const checkedAnswers = validateApplicationAnswers(fields, answers);
    setAnswerErrors(checkedAnswers.errors);

    // Hidden questions aren't asked, so nothing is sent for them.
    const text = (key: 'headline' | 'qualifications' | 'bio') => (shown(key) ? values[key] : '');
    const years = values.experienceYears.trim();
    const parsed = InstructorApplicationInputSchema.safeParse({
      headline: text('headline'),
      qualifications: text('qualifications'),
      bio: text('bio'),
      experienceYears: shown('experienceYears') && years !== '' ? Number(years) : null,
      registrationNumber: shown('registrationNumber') ? values.registrationNumber.trim() || null : null,
      answers: checkedAnswers.answers,
    });
    const next: Partial<Record<StandardApplicationFieldKey, string>> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as StandardApplicationFieldKey;
        if (key in values && !next[key]) next[key] = key === 'experienceYears' && Number.isNaN(Number(years)) ? t('fieldErrors.NUMBER') : issue.message;
      }
    } else {
      for (const [key, code] of Object.entries(missingStandardAnswers(standard, parsed.data))) {
        next[key as StandardApplicationFieldKey] = fieldError(code);
      }
    }
    setErrors(next);
    if (!parsed.success || Object.keys(next).length || Object.keys(checkedAnswers.errors).length) return;

    setPending(true);
    setFailed(false);
    const res = await bffFetch('/api/proxy/instructor-applications', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed.data),
    });
    setPending(false);
    if (!res.ok) {
      // The API re-checks every answer; show its per-question errors when it sends them.
      const body = (await res.json().catch(() => null)) as { fields?: Record<string, string> } | null;
      if (res.status === 400 && body?.fields) {
        const fromApi: Partial<Record<StandardApplicationFieldKey, string>> = {};
        const extra: Record<string, string> = {};
        for (const [key, code] of Object.entries(body.fields)) {
          if (key in values) fromApi[key as StandardApplicationFieldKey] = fieldError(code);
          else extra[key] = code;
        }
        setErrors(fromApi);
        setAnswerErrors(extra);
        return;
      }
      toast.error(tCommon('genericError'));
      return setFailed(true);
    }
    toast.success(t('toastSubmitted'));
    router.refresh();
  }

  const field = (key: StandardApplicationFieldKey, input: React.ReactNode) => {
    if (!shown(key)) return null;
    const hint = hintOf(key);
    return (
      <div className="flex flex-col gap-2">
        {isRequired(key) ? (
          <RequiredLabel htmlFor={`app-${key}`}>{labelOf(key)}</RequiredLabel>
        ) : (
          <Label htmlFor={`app-${key}`}>{labelOf(key)}</Label>
        )}
        {input}
        {hint ? <p id={`app-${key}-hint`} className="text-xs text-muted-foreground">{hint}</p> : null}
        {errors[key] ? (
          <p id={`app-${key}-error`} className="text-sm text-destructive">{errors[key]}</p>
        ) : null}
      </div>
    );
  };
  const aria = (key: StandardApplicationFieldKey) => ({
    id: `app-${key}`,
    required: isRequired(key),
    'aria-invalid': !!errors[key],
    'aria-describedby':
      [hintOf(key) ? `app-${key}-hint` : '', errors[key] ? `app-${key}-error` : ''].join(' ').trim() || undefined,
  });
  const showYears = shown('experienceYears');
  const showRegistration = shown('registrationNumber');

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5 surface p-6">
      <p className="text-sm text-muted-foreground">
        <span aria-hidden="true" className="me-1 text-destructive">*</span>
        {t('requiredNote')}
      </p>
      {field('headline', <Input {...aria('headline')} value={values.headline} onChange={set('headline')} placeholder={t('headlinePlaceholder')} />)}
      {field('qualifications', <Input {...aria('qualifications')} value={values.qualifications} onChange={set('qualifications')} placeholder={t('qualificationsPlaceholder')} />)}
      {showYears || showRegistration ? (
        <div className={`grid gap-5 sm:items-end ${showYears && showRegistration ? 'sm:grid-cols-2' : ''}`}>
          {/* Decimals allowed, e.g. 0.5 for six months. */}
          {field('experienceYears', <Input {...aria('experienceYears')} type="number" min={0} max={60} step="0.01" inputMode="decimal" value={values.experienceYears} onChange={set('experienceYears')} />)}
          {field('registrationNumber', <Input {...aria('registrationNumber')} value={values.registrationNumber} onChange={set('registrationNumber')} />)}
        </div>
      ) : null}
      {field('bio', <Textarea {...aria('bio')} rows={6} value={values.bio} onChange={set('bio')} />)}
      {fields.map((applicationField) => {
        const id = `app-extra-${applicationField.id}`;
        const errorId = `${id}-error`;
        const hintId = `${id}-hint`;
        const label = applicationField.label;
        const describedBy = [
          applicationField.helpText ? hintId : '',
          answerErrors[applicationField.key] ? errorId : '',
        ]
          .filter(Boolean)
          .join(' ') || undefined;
        const controlProps = {
          id,
          required: applicationField.required,
          'aria-invalid': !!answerErrors[applicationField.key],
          'aria-describedby': describedBy,
        };
        const value = answers[applicationField.key] ?? '';
        const onChange = (nextValue: string) => {
          setAnswers((current) => ({ ...current, [applicationField.key]: nextValue }));
          setAnswerErrors((current) => {
            const next = { ...current };
            delete next[applicationField.key];
            return next;
          });
        };
        const message = answerErrors[applicationField.key];

        return (
          <div key={applicationField.id} className="flex flex-col gap-2">
            <Label htmlFor={id}>
              {label}
              {applicationField.required ? <span aria-hidden="true" className="ms-1 text-destructive">*</span> : null}
            </Label>
            {applicationField.type === 'LONG_TEXT' ? (
              <Textarea
                {...controlProps}
                rows={4}
                maxLength={3000}
                value={value}
                onChange={(event) => onChange(event.target.value)}
              />
            ) : applicationField.type === 'SELECT' ? (
              <Select
                {...controlProps}
                value={value}
                onChange={(event) => onChange(event.target.value)}
              >
                <option value="">{t('chooseFieldOption')}</option>
                {applicationField.options.map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </Select>
            ) : (
              <Input
                {...controlProps}
                type={applicationField.type === 'NUMBER' ? 'number' : 'text'}
                maxLength={applicationField.type === 'TEXT' ? 300 : undefined}
                value={value}
                onChange={(event) => onChange(event.target.value)}
              />
            )}
            {applicationField.helpText ? (
              <p id={hintId} className="text-xs text-muted-foreground">{applicationField.helpText}</p>
            ) : null}
            {message ? (
              <p id={errorId} className="text-sm text-destructive">
                {t(`fieldErrors.${message}`)}
              </p>
            ) : null}
          </div>
        );
      })}
      {failed ? <p role="alert" className="text-sm text-destructive">{tCommon('genericError')}</p> : null}
      <Button type="submit" size="lg" disabled={pending} className="w-fit">
        {pending ? t('submitting') : t('submit')}
      </Button>
    </form>
  );
}
