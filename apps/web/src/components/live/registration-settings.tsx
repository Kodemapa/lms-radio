'use client';

import {
  APPLICATION_FIELD_TYPES,
  LIVE_LIMITS,
  type ApplicationFieldType,
  type LiveClassSummary,
  type LiveRegistrationField,
  type LiveRegistrationMode,
} from '@obgyn/types';
import { Button, Input, Label, Select, Textarea } from '@obgyn/ui';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { fromLocalInput, toLocalInput } from '@/lib/live';
import { DateTimeField } from './date-time-field';

export interface DraftField {
  key: string;
  label: string;
  helpText: string;
  type: ApplicationFieldType;
  /** SELECT choices, one per line. */
  optionsText: string;
  required: boolean;
}

export interface RegistrationDraft {
  mode: LiveRegistrationMode;
  /** Seat limit as typed ('' = unlimited). */
  capacity: string;
  /** datetime-local value ('' = when the class ends). */
  closesAt: string;
  fields: DraftField[];
}

/** A new stable answer key (the server requires ^[a-z][a-z0-9_]{1,39}$). */
const newKey = () => `q_${Math.random().toString(36).slice(2, 10)}`;

export function draftFrom(existing: LiveClassSummary | null): RegistrationDraft {
  return {
    mode: existing?.registrationMode ?? 'OFF',
    capacity: existing?.registrationCapacity ? String(existing.registrationCapacity) : '',
    closesAt: existing?.registrationClosesAt ? toLocalInput(existing.registrationClosesAt) : '',
    fields: (existing?.registrationFields ?? []).map((f) => ({
      key: f.key,
      label: f.label,
      helpText: f.helpText ?? '',
      type: f.type,
      optionsText: f.options.join('\n'),
      required: f.required,
    })),
  };
}

/** The draft as API input (validated again by the shared zod schema before saving). */
export function registrationInput(draft: RegistrationDraft): {
  registrationMode: LiveRegistrationMode;
  registrationFields: LiveRegistrationField[];
  registrationCapacity: number | null;
  registrationClosesAt: string | null;
} {
  return {
    registrationMode: draft.mode,
    registrationFields: draft.fields.map((f) => ({
      key: f.key,
      label: f.label.trim(),
      helpText: f.helpText.trim() || null,
      type: f.type,
      options:
        f.type === 'SELECT'
          ? [
              ...new Set(
                f.optionsText
                  .split('\n')
                  .map((o) => o.trim())
                  .filter(Boolean),
              ),
            ]
          : [],
      required: f.required,
    })),
    registrationCapacity: draft.capacity.trim() ? Math.round(Number(draft.capacity)) : null,
    registrationClosesAt: draft.closesAt ? fromLocalInput(draft.closesAt) : null,
  };
}

/** Schedule dialog → Registration (LMS-13): who may register, seat limit, deadline, questions. */
export function RegistrationSettings({
  value,
  onChange,
}: {
  value: RegistrationDraft;
  onChange: (next: RegistrationDraft) => void;
}) {
  const t = useTranslations('Live.registration.settings');
  const tTypes = useTranslations('Live.registration.fieldTypes');
  const set = (patch: Partial<RegistrationDraft>) => onChange({ ...value, ...patch });
  const setField = (index: number, patch: Partial<DraftField>) =>
    set({ fields: value.fields.map((f, i) => (i === index ? { ...f, ...patch } : f)) });
  const move = (index: number, by: -1 | 1) => {
    const next = [...value.fields];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    set({ fields: next });
  };

  return (
    <fieldset className="flex flex-col gap-4 rounded-2xl border border-border p-4">
      <legend className="px-1 text-sm font-semibold">{t('title')}</legend>
      <div className="flex flex-col gap-2">
        <Label htmlFor="reg-mode">{t('mode')}</Label>
        <Select
          id="reg-mode"
          value={value.mode}
          onChange={(e) => set({ mode: e.target.value as LiveRegistrationMode })}
        >
          <option value="OFF">{t('modes.OFF')}</option>
          <option value="ENROLLED">{t('modes.ENROLLED')}</option>
          <option value="OPEN">{t('modes.OPEN')}</option>
        </Select>
        <p className="text-xs text-muted-foreground">{t(`modeHints.${value.mode}`)}</p>
      </div>

      {value.mode !== 'OFF' ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor="reg-capacity">{t('capacity')}</Label>
              <Input
                id="reg-capacity"
                type="number"
                min={1}
                max={LIVE_LIMITS.registrationCapacityMax}
                inputMode="numeric"
                placeholder={t('unlimited')}
                value={value.capacity}
                onChange={(e) => set({ capacity: e.target.value })}
              />
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor="reg-closes">{t('closesAt')}</Label>
              <DateTimeField
                id="reg-closes"
                value={value.closesAt}
                clearable
                placeholder={t('closesAtEmpty')}
                describedBy="reg-closes-hint"
                onChange={(closesAt) => set({ closesAt })}
              />
              <p id="reg-closes-hint" className="text-xs text-muted-foreground">{t('closesAtHint')}</p>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div>
              <p className="text-sm font-medium">{t('questions')}</p>
              <p className="text-xs text-muted-foreground">{t('questionsHint')}</p>
            </div>
            {value.fields.map((f, i) => (
              <div key={f.key} className="flex flex-col gap-3 rounded-xl bg-muted/50 p-3">
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${f.key}-label`}>{t('question', { n: i + 1 })}</Label>
                    <Input
                      id={`${f.key}-label`}
                      value={f.label}
                      maxLength={120}
                      onChange={(e) => setField(i, { label: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${f.key}-type`}>{t('type')}</Label>
                    <Select
                      id={`${f.key}-type`}
                      value={f.type}
                      onChange={(e) =>
                        setField(i, { type: e.target.value as ApplicationFieldType })
                      }
                    >
                      {APPLICATION_FIELD_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {tTypes(type)}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
                {f.type === 'SELECT' ? (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${f.key}-options`}>{t('options')}</Label>
                    <Textarea
                      id={`${f.key}-options`}
                      rows={3}
                      value={f.optionsText}
                      onChange={(e) => setField(i, { optionsText: e.target.value })}
                    />
                    <p className="text-xs text-muted-foreground">{t('optionsHint')}</p>
                  </div>
                ) : null}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${f.key}-help`}>{t('helpText')}</Label>
                  <Input
                    id={`${f.key}-help`}
                    value={f.helpText}
                    maxLength={300}
                    onChange={(e) => setField(i, { helpText: e.target.value })}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={f.required}
                      onChange={(e) => setField(i, { required: e.target.checked })}
                    />
                    {t('required')}
                  </label>
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={i === 0}
                      aria-label={t('moveUp')}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp aria-hidden className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={i === value.fields.length - 1}
                      aria-label={t('moveDown')}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown aria-hidden className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      aria-label={t('remove')}
                      onClick={() => set({ fields: value.fields.filter((_, j) => j !== i) })}
                    >
                      <Trash2 aria-hidden className="size-4" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
            {value.fields.length < LIVE_LIMITS.registrationFieldsMax ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-start"
                onClick={() =>
                  set({
                    fields: [
                      ...value.fields,
                      {
                        key: newKey(),
                        label: '',
                        helpText: '',
                        type: 'TEXT',
                        optionsText: '',
                        required: false,
                      },
                    ],
                  })
                }
              >
                <Plus aria-hidden className="size-4" />
                {t('addQuestion')}
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
    </fieldset>
  );
}
