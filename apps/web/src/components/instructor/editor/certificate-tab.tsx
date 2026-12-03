'use client';

import { CertificateTemplateSchema, type CertificateTemplate, type InstructorCourse } from '@obgyn/types';
import { Button, Input, Label, Switch, Textarea, toast } from '@obgyn/ui';
import { Plus, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState, useRef } from 'react';
import { api, courseApi } from '@/lib/instructor-api';
import { CertificateView } from '../../certificate/certificate-view';
import { FileUpload } from './file-upload';
import { useConfirmDelete } from '../confirm-dialog';

/**
 * Certificate on/off switch plus the designer, with a live preview of exactly what
 * learners receive. The switch saves the same setting as the Pricing tab.
 */
export function CertificateTab({
  course,
  locked,
  onCourseChange,
}: {
  course: InstructorCourse;
  locked: boolean;
  onCourseChange: (course: InstructorCourse) => void;
}) {
  const courseId = course.id;
  const courseTitle = course.title;
  const enabled = course.certificateEnabled;
  const t = useTranslations('Instructor.editor.certDesign');
  const tEditor = useTranslations('Instructor.editor');
  const tCert = useTranslations('Certificate');
  const tCommon = useTranslations('Common');
  const { confirmDelete, dialog: deleteDialog } = useConfirmDelete();
  const format = useFormatter();
  const [template, setTemplate] = useState<CertificateTemplate | null>(null);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);

  const setEnabled = async (next: boolean) => {
    setSwitching(true);
    try {
      // Same endpoint as the Pricing tab; price settings are sent back unchanged.
      onCourseChange(
        await courseApi('PATCH', `courses/${courseId}/pricing`, {
          isFree: course.isFree,
          pricePaise: course.isFree ? 0 : course.pricePaise,
          discountPricePaise: course.isFree ? null : course.discountPricePaise,
          certificateEnabled: next,
          certificateFeePaise: course.isFree && next ? course.certificateFeePaise : null,
        }),
      );
      toast.success(next ? t('switchedOn') : t('switchedOff'));
    } catch (e) {
      toast.error((e as { messageText?: string }).messageText ?? tCommon('genericError'));
    } finally {
      setSwitching(false);
    }
  };

  // Load once per course. Not on every re-render: a save anywhere (e.g. uploading a signature)
  // refreshes the page, and reloading here would throw away unsaved edits.
  const tCommonRef = useRef(tCommon);
  tCommonRef.current = tCommon;
  useEffect(() => {
    api('GET', `instructor/courses/${courseId}/certificate-template`)
      .then((data) => setTemplate(CertificateTemplateSchema.parse(data)))
      .catch(() => setError(tCommonRef.current('genericError')));
  }, [courseId]);

  if (!template) return <p role="status">{error ?? tCommon('loading')}</p>;
  const set = (patch: Partial<CertificateTemplate>) => {
    setTemplate({ ...template, ...patch });
    setStatus('idle');
  };
  const setSignatory = (i: number, patch: Partial<CertificateTemplate['signatories'][number]>) =>
    set({ signatories: template.signatories.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  const save = async () => {
    const parsed = CertificateTemplateSchema.safeParse(template);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? tCommon('genericError'));
    setStatus('saving');
    setError(null);
    try {
      setTemplate(CertificateTemplateSchema.parse(await api('PUT', `instructor/courses/${courseId}/certificate-template`, parsed.data)));
      setStatus('saved');
      toast.success(tCommon('toast.saved'));
    } catch (e) {
      setStatus('error');
      toast.error(tCommon('genericError'));
      setError((e as { messageText?: string }).messageText ?? tCommon('genericError'));
    }
  };

  const issuedDate = format.dateTime(new Date(), { dateStyle: 'long' });
  const text = (id: keyof CertificateTemplate, label: string, max: number, area = false) => (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`cert-${id}`}>{label}</Label>
      {area ? (
        <Textarea id={`cert-${id}`} rows={2} maxLength={max} value={(template[id] as string | null) ?? ''} onChange={(e) => set({ [id]: e.target.value || (id === 'heading' ? '' : null) } as Partial<CertificateTemplate>)} />
      ) : (
        <Input id={`cert-${id}`} maxLength={max} value={(template[id] as string | null) ?? ''} onChange={(e) => set({ [id]: e.target.value } as Partial<CertificateTemplate>)} />
      )}
    </div>
  );

  return (
    <>
    <div className="grid gap-6 xl:grid-cols-[420px_1fr]">
      <div className="flex flex-col gap-5 surface p-5">
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
        <div className="flex items-start justify-between gap-4 rounded-xl border border-border p-3">
          <div>
            <Label htmlFor="cert-enabled">{t('enabledLabel')}</Label>
            <p id="cert-enabled-hint" className="text-sm text-muted-foreground">{enabled ? t('enabledOnHint') : t('enabledOffHint')}</p>
          </div>
          <Switch id="cert-enabled" checked={enabled} disabled={locked || switching} onCheckedChange={(next) => void setEnabled(next)} aria-describedby="cert-enabled-hint" />
        </div>
        {text('issuerName', t('issuerName'), 120)}
        {text('issuerTagline', t('issuerTagline'), 200)}
        <div className="flex flex-col gap-2">
          <FileUpload kind="IMAGE" label={t('logo')} currentName={template.logoAssetId ? tEditor('fileReady') : null} onUploaded={({ assetId }) => set({ logoAssetId: assetId })} />
          {template.logoAssetId ? (
            <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => set({ logoAssetId: null })}>{t('removeImage')}</Button>
          ) : null}
        </div>
        {text('heading', t('heading'), 80)}
        {text('preamble', t('preamble'), 200)}
        {text('body', t('body'), 400, true)}
        <div className="flex items-center gap-3">
          <Label htmlFor="cert-accent">{t('accent')}</Label>
          <input id="cert-accent" type="color" value={template.accentColor} onChange={(e) => set({ accentColor: e.target.value })} className="h-9 w-14 cursor-pointer rounded border border-border bg-transparent" />
          <span className="font-mono text-sm">{template.accentColor}</span>
        </div>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-medium">{t('signatories')}</legend>
          {template.signatories.map((s, i) => (
            <div key={i} className="flex flex-col gap-2 rounded-xl border border-border p-3">
              <div className="flex items-center gap-2">
                <Input aria-label={t('signatoryName')} placeholder={t('signatoryName')} value={s.name} maxLength={80} onChange={(e) => setSignatory(i, { name: e.target.value })} />
                <button type="button" aria-label={tCommon('remove')} className="rounded p-2 text-muted-foreground hover:text-destructive" onClick={() => confirmDelete(() => set({ signatories: template.signatories.filter((_, j) => j !== i) }), s.name)}>
                  <Trash2 aria-hidden className="size-4" />
                </button>
              </div>
              <Input aria-label={t('signatoryDesignation')} placeholder={t('signatoryDesignation')} value={s.designation} maxLength={120} onChange={(e) => setSignatory(i, { designation: e.target.value })} />
              <FileUpload kind="IMAGE" label={t('signature')} currentName={s.signatureAssetId ? tEditor('fileReady') : null} onUploaded={({ assetId }) => setSignatory(i, { signatureAssetId: assetId })} />
            </div>
          ))}
          {template.signatories.length < 3 ? (
            <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => set({ signatories: [...template.signatories, { name: '', designation: '', signatureAssetId: null }] })}>
              <Plus aria-hidden className="size-4" />
              {t('addSignatory')}
            </Button>
          ) : null}
        </fieldset>
        {text('footerNote', t('footer'), 300, true)}
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={save} disabled={status === 'saving'}>{status === 'saving' ? tCommon('saving') : t('save')}</Button>
          <span aria-live="polite" className="text-sm">
            {status === 'saved' ? <span className="text-success">{tCommon('saved')}</span> : null}
            {error ? <span role="alert" className="text-destructive">{error}</span> : null}
          </span>
        </div>
      </div>
      <section aria-labelledby="cert-preview" className="flex flex-col gap-2 xl:sticky xl:top-20 xl:self-start">
        <h2 id="cert-preview" className="font-semibold">{t('preview')}</h2>
        <div className="shadow-lg">
          <CertificateView
            template={template}
            vars={{ learnerName: t('sampleName'), courseTitle, issuedDate, serial: 'OBG-2026-SAMPLE' }}
            labels={{
              issued: tCert('issued', { date: issuedDate }),
              serial: tCert('serial', { serial: 'OBG-2026-SAMPLE' }),
              verifyAt: tCert('verifyAt', { url: 'https://…/certificates/OBG-2026-SAMPLE' }),
            }}
          />
        </div>
      </section>
    </div>
      {deleteDialog}
    </>
  );
}
