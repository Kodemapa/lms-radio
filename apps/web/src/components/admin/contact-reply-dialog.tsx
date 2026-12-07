'use client';

import { type ContactMessage } from '@obgyn/types';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  toast,
} from '@obgyn/ui';
import { Copy, ExternalLink, Mail } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

/** Gmail's compose URL limit is generous, but very long quotes are trimmed to stay well within it. */
const QUOTE_LIMIT = 1500;

function replyParts(message: ContactMessage, intro: string) {
  const subject = `Re: ${message.subject}`;
  const original = message.message.length > QUOTE_LIMIT ? `${message.message.slice(0, QUOTE_LIMIT)}…` : message.message;
  const quoted = original
    .split(/\r?\n/)
    .map((line) => `> ${line}`)
    .join('\n');
  const body = `${intro}\n\n\n${quoted}`;
  return { subject, body };
}

/**
 * Reply to a contact message by email. A bare mailto: link does nothing in browsers on a
 * computer with no desktop mail app (common on Windows with web mail), so the admin chooses:
 * Gmail in a new tab, the default email app, or copying the address.
 */
export function ContactReplyButton({ message }: { message: ContactMessage }) {
  const t = useTranslations('Admin.inbox');
  const tCommon = useTranslations('Common');
  const [open, setOpen] = useState(false);
  const { subject, body } = replyParts(message, t('replyIntro', { name: message.name, subject: message.subject }));

  const gmail = `https://mail.google.com/mail/?${new URLSearchParams({ view: 'cm', fs: '1', to: message.email, su: subject, body })}`;
  const mailto = `mailto:${encodeURIComponent(message.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.email);
      toast.success(t('replyCopied', { email: message.email }));
    } catch {
      toast.error(t('replyCopyFailed'));
    }
  };

  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={t('replyTo', { name: message.name })}>
        <Mail aria-hidden className="size-4" />
        {t('reply')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        {open ? (
          <DialogContent closeLabel={tCommon('close')}>
            <DialogHeader>
              <DialogTitle>{t('replyTitle', { name: message.name })}</DialogTitle>
              <DialogDescription>{t('replyHint')}</DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted-foreground">{t('replyToLabel')}</dt>
              <dd className="break-all font-medium">{message.email}</dd>
              <dt className="text-muted-foreground">{t('replySubjectLabel')}</dt>
              <dd className="break-words font-medium">{subject}</dd>
            </dl>
            <div className="flex flex-col gap-2">
              <a
                href={gmail}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ExternalLink aria-hidden className="size-4" />
                {t('replyGmail')}
              </a>
              <a
                href={mailto}
                onClick={() => setOpen(false)}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-border px-4 py-2.5 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Mail aria-hidden className="size-4" />
                {t('replyMailApp')}
              </a>
              <Button type="button" variant="outline" className="rounded-full" onClick={copy}>
                <Copy aria-hidden className="size-4" />
                {t('replyCopy')}
              </Button>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {tCommon('close')}
              </Button>
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}
