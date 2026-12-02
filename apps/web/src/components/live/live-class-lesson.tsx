'use client';

import { LiveClassListSchema, type LiveClassSummary } from '@obgyn/types';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { api } from '@/lib/instructor-api';
import { LiveClassList } from './live-class-list';

/** A LIVE_CLASS lesson in the player: its scheduled classes and how completion works. */
export function LiveClassLesson({ lessonId, onLoaded }: { lessonId: string; onLoaded?: (scheduled: number) => void }) {
  const t = useTranslations('Live');
  const tCommon = useTranslations('Common');
  const [items, setItems] = useState<LiveClassSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    api('GET', `learn/lessons/${lessonId}/live-classes`)
      .then((body) => {
        if (!active) return;
        const list = LiveClassListSchema.parse(body).items;
        setItems(list);
        onLoaded?.(list.filter((c) => c.status !== 'CANCELLED').length);
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
    // onLoaded is a fresh function each render; reload only for another lesson.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId]);

  if (failed) return <p role="alert" className="text-sm text-destructive">{tCommon('genericError')}</p>;
  if (!items) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 aria-hidden className="size-4 animate-spin" />
        {tCommon('loading')}
      </p>
    );
  }
  const threshold = items.find((c) => c.status !== 'CANCELLED')?.completionPercent;
  return (
    <div className="flex flex-col gap-3">
      {items.length === 0 ? <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">{t('lessonNotScheduled')}</p> : <LiveClassList items={items} showCourse={false} />}
      {threshold ? <p className="text-sm text-muted-foreground">{t('lessonCompletion', { percent: threshold })}</p> : null}
    </div>
  );
}
