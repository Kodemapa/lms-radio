'use client';

import {
  APPLICATION_FIELD_TYPES,
  ApplicationFieldInputSchema,
  StandardApplicationFieldUpdateSchema,
  type ApplicationField,
  type ApplicationFieldType,
  type StandardApplicationField,
} from '@obgyn/types';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  Textarea,
  toast,
} from '@obgyn/ui';
import { ArrowDown, ArrowUp, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type FormEvent, useState } from 'react';
import { ConfirmDialog } from '@/components/instructor/confirm-dialog';
import { ApiClientError, api } from '@/lib/instructor-api';
import { dangerIconButton, iconButton } from './icon-button';
import { RequiredLabel } from './required-label';

type Form = {
  id: string | null;
  key: string;
  label: string;
  labelHi: string;
  helpText: string;
  type: ApplicationFieldType;
  options: string;
  required: boolean;
  active: boolean;
};
const EMPTY: Form = { id: null, key: '', label: '', labelHi: '', helpText: '', type: 'TEXT', options: '', required: false, active: true };

/** Admin editor for the extra questions on "Become an instructor". */
type StandardForm = { key: StandardApplicationField['key']; label: string; helpText: string; required: boolean };

export function ApplicationFieldsManager({
  initial,
  initialStandard,
}: {
  initial: ApplicationField[];
  /** The built-in questions as currently configured. */
  initialStandard: StandardApplicationField[];
}) {
  const t = useTranslations('Admin.formFields');
  const tCommon = useTranslations('Common');
  const tApply = useTranslations('BecomeInstructor');
  const [fields, setFields] = useState(initial);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [deleting, setDeleting] = useState<ApplicationField | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [standard, setStandard] = useState(initialStandard);
  const [standardForm, setStandardForm] = useState<StandardForm | null>(null);
  const [hiding, setHiding] = useState<StandardApplicationField | null>(null);

  const standardLabel = (field: Pick<StandardApplicationField, 'key' | 'label'>) => field.label ?? tApply(field.key);

  /** Saves one built-in question's settings (wording, required, hidden). */
  const putStandard = async (field: StandardApplicationField, changes: Partial<Omit<StandardApplicationField, 'key'>>) => {
    const parsed = StandardApplicationFieldUpdateSchema.safeParse({
      label: field.label,
      helpText: field.helpText,
      required: field.required,
      hidden: field.hidden,
      ...changes,
    });
    if (!parsed.success) throw new Error(parsed.error.issues.map((issue) => issue.message).join(' '));
    setStandard(await api<StandardApplicationField[]>('PUT', `admin/application-fields/standard/${field.key}`, parsed.data));
  };

  const saveStandard = async (event: FormEvent) => {
    event.preventDefault();
    if (!standardForm) return;
    const field = standard.find((item) => item.key === standardForm.key);
    if (!field) return;
    setPending(true);
    setError(null);
    try {
      await putStandard(field, {
        label: standardForm.label.trim() || null,
        helpText: standardForm.helpText.trim() || null,
        required: standardForm.required,
      });
      toast.success(t('standardSaved', { label: standardForm.label.trim() || tApply(field.key) }));
      setStandardForm(null);
    } catch (requestError) {
      const code = requestError instanceof ApiClientError ? requestError.body?.code : undefined;
      setError(
        code === 'PCPNDT_BLOCKED'
          ? tCommon('pcpndt')
          : requestError instanceof ApiClientError || !(requestError instanceof Error)
            ? t('errors.failed')
            : requestError.message,
      );
    } finally {
      setPending(false);
    }
  };

  const setHidden = async (field: StandardApplicationField, hidden: boolean) => {
    setStatus(null);
    try {
      await putStandard(field, { hidden });
      toast.success(t(hidden ? 'hidden' : 'restored', { label: standardLabel(field) }));
    } catch {
      setStatus(t('errors.failed'));
    }
  };

  const refresh = async () => setFields(await api<ApplicationField[]>('GET', 'admin/application-fields'));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!form) return;
    const parsed = ApplicationFieldInputSchema.safeParse({
      key: form.key,
      label: form.label,
      labelHi: form.labelHi || null,
      helpText: form.helpText || null,
      type: form.type,
      options: form.type === 'SELECT' ? form.options.split('\n').map((line) => line.trim()).filter(Boolean) : [],
      required: form.required,
      active: form.active,
    });
    if (!parsed.success) return setError(parsed.error.issues.map((issue) => issue.message).join(' '));
    setPending(true);
    setError(null);
    try {
      if (form.id) await api('PATCH', `admin/application-fields/${form.id}`, parsed.data);
      else await api('POST', 'admin/application-fields', parsed.data);
      await refresh();
      toast.success(t('saved', { label: parsed.data.label }));
      setForm(null);
    } catch (requestError) {
      const code = requestError instanceof ApiClientError ? requestError.body?.code : undefined;
      setError(code === 'KEY_TAKEN' ? t('errors.keyTaken') : code === 'PCPNDT_BLOCKED' ? tCommon('pcpndt') : t('errors.failed'));
    } finally {
      setPending(false);
    }
  };

  const move = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= fields.length) return;
    const ids = fields.map((field) => field.id);
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    try {
      setFields(await api<ApplicationField[]>('PUT', 'admin/application-fields/order', { ids }));
      toast.success(t('moved'));
    } catch {
      setStatus(t('errors.failed'));
    }
  };

  const edit = (field: ApplicationField) => {
    setError(null);
    setForm({
      id: field.id,
      key: field.key,
      label: field.label,
      labelHi: field.labelHi ?? '',
      helpText: field.helpText ?? '',
      type: field.type,
      options: field.options.join('\n'),
      required: field.required,
      active: field.active,
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button onClick={() => { setError(null); setForm(EMPTY); }}>
          <Plus aria-hidden className="size-4" />
          {t('add')}
        </Button>
      </div>
      <p role="status" aria-live="polite" className="text-sm">{status}</p>

      {/* The standard questions are part of every application; admins can't remove them. */}
      <section aria-labelledby="standard-fields" className="flex flex-col gap-2">
        <h2 id="standard-fields" className="font-semibold">{t('standardTitle')}</h2>
        <p className="text-sm text-muted-foreground">{t('standardIntro')}</p>
        <ul className="flex flex-col gap-2">
          {standard.map((field) => {
            const label = standardLabel(field);
            return (
              <li
                key={field.key}
                className={`flex items-center gap-3 rounded-xl border border-border py-2 ps-3 ${field.hidden ? 'border-dashed bg-card opacity-70' : 'bg-muted/40'}`}
              >
                <div className="min-w-0 flex-1">
                  <p className="break-words font-medium">
                    {label}
                    {field.required && !field.hidden ? (
                      <span className="ms-1 text-destructive" aria-label={t('required')}>*</span>
                    ) : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    <span className="font-mono">{field.key}</span> · {t('standardBadge')} ·{' '}
                    {field.hidden ? t('hiddenBadge') : field.required ? t('required') : t('optional')}
                  </p>
                  {field.helpText ? <p className="text-xs text-muted-foreground">{field.helpText}</p> : null}
                </div>
                <div className="ms-auto flex shrink-0 items-center gap-1 pe-2">
                  <button
                    type="button"
                    className={iconButton}
                    aria-label={t('edit', { label })}
                    title={t('editShort')}
                    onClick={() => {
                      setError(null);
                      setStandardForm({
                        key: field.key,
                        label: field.label ?? '',
                        helpText: field.helpText ?? '',
                        required: field.required,
                      });
                    }}
                  >
                    <Pencil aria-hidden className="size-4" />
                  </button>
                  {field.hidden ? (
                    <button
                      type="button"
                      className={iconButton}
                      aria-label={t('restore', { label })}
                      title={t('restoreShort')}
                      onClick={() => setHidden(field, false)}
                    >
                      <RotateCcw aria-hidden className="size-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={dangerIconButton}
                      aria-label={t('delete', { label })}
                      title={t('deleteShort')}
                      onClick={() => setHiding(field)}
                    >
                      <Trash2 aria-hidden className="size-4" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <h2 className="mt-2 font-semibold">{t('extraTitle')}</h2>
      {fields.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">{t('empty')}</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {fields.map((field, index) => (
            <li key={field.id} className="flex items-center gap-3 rounded-xl border border-border bg-card py-2 ps-3">
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium">
                  {field.label}
                  {field.required ? <span className="ms-1 text-destructive" aria-label={t('required')}>*</span> : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  <span className="font-mono">{field.key}</span> · {t(`types.${field.type}`)}
                  {field.type === 'SELECT' ? ` · ${field.options.join(', ')}` : ''}
                  {!field.active ? ` · ${t('inactive')}` : ''}
                </p>
              </div>
              <div className="ms-auto flex shrink-0 items-center gap-1 pe-2">
                <button type="button" className={iconButton} aria-label={t('moveUp', { label: field.label })} title={t('moveUpShort')} disabled={index === 0} onClick={() => move(index, -1)}>
                  <ArrowUp aria-hidden className="size-4" />
                </button>
                <button type="button" className={iconButton} aria-label={t('moveDown', { label: field.label })} title={t('moveDownShort')} disabled={index === fields.length - 1} onClick={() => move(index, 1)}>
                  <ArrowDown aria-hidden className="size-4" />
                </button>
                <button type="button" className={iconButton} aria-label={t('edit', { label: field.label })} title={t('editShort')} onClick={() => edit(field)}>
                  <Pencil aria-hidden className="size-4" />
                </button>
                <button type="button" className={dangerIconButton} aria-label={t('delete', { label: field.label })} title={t('deleteShort')} onClick={() => setDeleting(field)}>
                  <Trash2 aria-hidden className="size-4" />
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <Dialog open={form !== null} onOpenChange={(open) => !open && !pending && setForm(null)}>
        {form ? (
          <DialogContent keepOpenOnOutsideClick closeLabel={tCommon('close')}>
            <form onSubmit={save} noValidate className="flex max-h-[80vh] flex-col gap-4 overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{form.id ? t('editTitle') : t('addTitle')}</DialogTitle>
                <DialogDescription>{t('formHint')}</DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-1.5">
                <RequiredLabel htmlFor="field-label">{t('label')}</RequiredLabel>
                <Input id="field-label" required maxLength={120} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1.5">
                <RequiredLabel htmlFor="field-key">{t('key')}</RequiredLabel>
                <Input
                  id="field-key"
                  required
                  maxLength={40}
                  disabled={!!form.id}
                  value={form.key}
                  aria-describedby="field-key-hint"
                  onChange={(e) => setForm({ ...form, key: e.target.value.toLowerCase() })}
                />
                <p id="field-key-hint" className="text-xs text-muted-foreground">{t('keyHint')}</p>
              </div>
              <div className="flex flex-col gap-1.5">
                <RequiredLabel htmlFor="field-type">{t('type')}</RequiredLabel>
                <Select id="field-type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as ApplicationFieldType })}>
                  {APPLICATION_FIELD_TYPES.map((type) => (
                    <option key={type} value={type}>{t(`types.${type}`)}</option>
                  ))}
                </Select>
              </div>
              {form.type === 'SELECT' ? (
                <div className="flex flex-col gap-1.5">
                  <RequiredLabel htmlFor="field-options">{t('options')}</RequiredLabel>
                  <Textarea
                    id="field-options"
                    rows={4}
                    required
                    value={form.options}
                    aria-describedby="field-options-hint"
                    onChange={(e) => setForm({ ...form, options: e.target.value })}
                  />
                  <p id="field-options-hint" className="text-xs text-muted-foreground">{t('optionsHint')}</p>
                </div>
              ) : null}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="field-help">{t('helpText')}</Label>
                <Input id="field-help" maxLength={300} value={form.helpText} onChange={(e) => setForm({ ...form, helpText: e.target.value })} />
              </div>
              <div className="flex flex-wrap gap-6">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4" checked={form.required} onChange={(e) => setForm({ ...form, required: e.target.checked })} />
                  {t('required')}
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
                  {t('active')}
                </label>
              </div>
              {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
              <DialogFooter>
                <Button type="button" variant="outline" disabled={pending} onClick={() => setForm(null)}>{tCommon('cancel')}</Button>
                <Button type="submit" disabled={pending}>{pending ? tCommon('saving') : tCommon('save')}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>

      <Dialog open={standardForm !== null} onOpenChange={(open) => !open && !pending && setStandardForm(null)}>
        {standardForm ? (
          <DialogContent keepOpenOnOutsideClick closeLabel={tCommon('close')}>
            <form onSubmit={saveStandard} noValidate className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle>{t('editStandardTitle')}</DialogTitle>
                <DialogDescription>{t('editStandardHint')}</DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="standard-label">{t('label')}</Label>
                <Input
                  id="standard-label"
                  maxLength={120}
                  value={standardForm.label}
                  placeholder={t('labelPlaceholder', { label: tApply(standardForm.key) })}
                  onChange={(e) => setStandardForm({ ...standardForm, label: e.target.value })}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="standard-help">{t('helpText')}</Label>
                <Input
                  id="standard-help"
                  maxLength={300}
                  value={standardForm.helpText}
                  onChange={(e) => setStandardForm({ ...standardForm, helpText: e.target.value })}
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={standardForm.required}
                  onChange={(e) => setStandardForm({ ...standardForm, required: e.target.checked })}
                />
                {t('required')}
              </label>
              {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
              <DialogFooter>
                <Button type="button" variant="outline" disabled={pending} onClick={() => setStandardForm(null)}>{tCommon('cancel')}</Button>
                <Button type="submit" disabled={pending}>{pending ? tCommon('saving') : tCommon('save')}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={hiding !== null}
        onOpenChange={(open) => !open && setHiding(null)}
        title={t('hideTitle', { label: hiding ? standardLabel(hiding) : '' })}
        body={t('hideBody')}
        confirmLabel={t('hideConfirm')}
        onConfirm={async () => {
          if (hiding) await setHidden(hiding, true);
        }}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('deleteTitle', { label: deleting?.label ?? '' })}
        body={t('deleteBody')}
        confirmLabel={tCommon('delete')}
        onConfirm={async () => {
          if (!deleting) return;
          await api('DELETE', `admin/application-fields/${deleting.id}`);
          await refresh();
          toast.success(t('deleted', { label: deleting.label }));
        }}
      />
    </div>
  );
}
