'use client';

import { SignedMediaUrlSchema, type SignedMediaUrl } from '@obgyn/types';
import { ProtectedSurface } from '@obgyn/ui';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { bffFetch } from '@/lib/client-fetch';

/**
 * Shows an image through a ≤5-minute, session-bound URL under the moving watermark,
 * like PdfLesson does for documents (no right-click save, no dragging the image out).
 */
export function ProtectedImage({ assetId, alt }: { assetId: string; alt: string }) {
  const t = useTranslations('Player');
  const [media, setMedia] = useState<SignedMediaUrl | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setMedia(null);
    setFailed(false);
    bffFetch(`/api/proxy/media/${assetId}/url`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        return SignedMediaUrlSchema.parse(await res.json());
      })
      .then((next) => !cancelled && setMedia(next))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [assetId]);

  if (failed) return <p role="alert" className="rounded-lg border border-border p-8 text-center text-destructive">{t('pdf.loadFailed')}</p>;
  if (!media) return <div role="status" className="h-[50vh] animate-pulse rounded-lg bg-muted" />;

  return (
    <div className="flex flex-col gap-2">
      <ProtectedSurface
        className="flex max-h-[75vh] items-center justify-center overflow-auto rounded-lg border border-border bg-black/5"
        watermarkLines={[media.watermark.displayName, `u:${media.watermark.userRef} s:${media.watermark.sessionRef}`]}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a signed, short-lived URL: next/image would cache it */}
        <img src={media.url} alt={alt} draggable={false} className="max-h-[75vh] w-auto select-none object-contain" onError={() => setFailed(true)} />
      </ProtectedSurface>
      <p className="text-xs text-muted-foreground">{t('pdfNotice')}</p>
    </div>
  );
}
