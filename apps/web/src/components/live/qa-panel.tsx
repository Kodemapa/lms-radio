'use client';

import { LIVE_LIMITS, type LiveQuestion } from '@obgyn/types';
import { Button, Textarea, toast } from '@obgyn/ui';
import { Eye, EyeOff, MessageCircleQuestion, Reply, Send } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/instructor-api';
import { errorMessage } from './schedule-dialog';

/**
 * Real-time Q&A beside the meeting. Learners ask; the course team answers, edits answers and
 * hides off-topic questions. Everything is stored (LiveQuestion) and arrives through the
 * classroom long poll, so it appears for everyone within a moment.
 */
export function QaPanel({
  liveClassId,
  questions,
  host,
  canAsk,
  onChanged,
}: {
  liveClassId: string;
  questions: LiveQuestion[];
  host: boolean;
  canAsk: boolean;
  /** Called after our own write so the state refreshes at once. */
  onChanged: () => void;
}) {
  const t = useTranslations('Live.qa');
  const tLive = useTranslations('Live');
  const tCommon = useTranslations('Common');
  const format = useFormatter();
  const [text, setText] = useState('');
  const [pending, setPending] = useState(false);
  const [filter, setFilter] = useState<'all' | 'open'>('all');
  const [replying, setReplying] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const list = useRef<HTMLOListElement>(null);
  const stickToBottom = useRef(true);
  const [announcement, setAnnouncement] = useState('');
  const seenAnswers = useRef<Set<string> | null>(null);

  const shown = useMemo(() => (filter === 'open' ? questions.filter((q) => !q.answer && !q.hidden) : questions), [questions, filter]);

  // Follow new questions unless the reader has scrolled up.
  useEffect(() => {
    const el = list.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [shown.length]);

  // Screen readers: announce answers to my own questions as they arrive.
  useEffect(() => {
    const answered = questions.filter((q) => q.mine && q.answer);
    if (seenAnswers.current === null) {
      seenAnswers.current = new Set(answered.map((q) => q.id));
      return;
    }
    const fresh = answered.filter((q) => !seenAnswers.current!.has(q.id));
    for (const q of fresh) seenAnswers.current.add(q.id);
    if (fresh.length) {
      setAnnouncement(t('answeredAnnouncement', { count: fresh.length }));
      if (!host) toast.info(t('answeredToast'));
    }
  }, [questions, host, t]);

  const ask = async () => {
    const clean = text.trim();
    if (!clean || pending) return;
    setPending(true);
    try {
      await api('POST', `learn/live-classes/${liveClassId}/questions`, { text: clean });
      setText('');
      stickToBottom.current = true;
      onChanged();
    } catch (error) {
      toast.error(errorMessage(tLive, error, tCommon('genericError')));
    } finally {
      setPending(false);
    }
  };

  const sendAnswer = async (questionId: string) => {
    const clean = reply.trim();
    if (!clean || pending) return;
    setPending(true);
    try {
      await api('POST', `instructor/live-questions/${questionId}/answer`, { answer: clean });
      setReplying(null);
      setReply('');
      onChanged();
    } catch (error) {
      toast.error(errorMessage(tLive, error, tCommon('genericError')));
    } finally {
      setPending(false);
    }
  };

  const toggleHidden = async (q: LiveQuestion) => {
    try {
      await api('POST', `instructor/live-questions/${q.id}/hide`, { hidden: !q.hidden });
      onChanged();
    } catch {
      toast.error(tCommon('genericError'));
    }
  };

  const openCount = questions.filter((q) => !q.answer && !q.hidden).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p aria-live="polite" className="sr-only">{announcement}</p>
      {host ? (
        <div role="group" aria-label={t('filterLabel')} className="flex gap-1 border-b border-border px-3 py-2">
          {(['all', 'open'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={`rounded-full px-3 py-1 text-xs font-medium ${filter === value ? 'bg-primary text-primary-foreground' : 'hover:bg-primary-light'}`}
            >
              {value === 'all' ? t('filterAll', { count: questions.length }) : t('filterOpen', { count: openCount })}
            </button>
          ))}
        </div>
      ) : null}

      <ol
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        aria-label={t('listLabel')}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3"
      >
        {shown.length === 0 ? (
          <li className="m-auto flex flex-col items-center gap-2 p-6 text-center text-sm text-muted-foreground">
            <MessageCircleQuestion aria-hidden className="size-8" />
            {host ? t('emptyHost') : t('empty')}
          </li>
        ) : (
          shown.map((q) => (
            <li key={q.id} className={`rounded-2xl border p-3 text-sm ${q.mine ? 'border-primary/40 bg-primary-light/40' : 'border-border bg-card'} ${q.hidden ? 'opacity-60' : ''}`}>
              <p className="mb-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{q.mine ? t('you') : q.askedBy}</span>
                <time dateTime={q.createdAt}>{format.dateTime(new Date(q.createdAt), { hour: 'numeric', minute: '2-digit' })}</time>
                {q.hidden ? <span className="rounded-full bg-muted px-2">{host ? t('hidden') : t('hiddenMine')}</span> : null}
              </p>
              <p className="whitespace-pre-wrap break-words">{q.text}</p>
              {q.answer ? (
                <div className="mt-2 rounded-xl bg-muted/70 p-2.5">
                  <p className="mb-0.5 text-xs font-semibold text-primary">{t('answeredBy', { name: q.answeredBy ?? t('instructor') })}</p>
                  <p className="whitespace-pre-wrap break-words">{q.answer}</p>
                </div>
              ) : null}
              {host ? (
                replying === q.id ? (
                  <form
                    className="mt-2 flex flex-col gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void sendAnswer(q.id);
                    }}
                  >
                    <label htmlFor={`reply-${q.id}`} className="sr-only">{t('answerLabel')}</label>
                    <Textarea
                      id={`reply-${q.id}`}
                      rows={2}
                      autoFocus
                      maxLength={LIVE_LIMITS.answerMax}
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                          e.preventDefault();
                          void sendAnswer(q.id);
                        }
                        if (e.key === 'Escape') setReplying(null);
                      }}
                    />
                    <div className="flex justify-end gap-2">
                      <Button type="button" size="sm" variant="ghost" onClick={() => setReplying(null)}>{tCommon('cancel')}</Button>
                      <Button type="submit" size="sm" disabled={pending || !reply.trim()}>{t('sendAnswer')}</Button>
                    </div>
                  </form>
                ) : (
                  <div className="mt-2 flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 px-2"
                      onClick={() => {
                        setReplying(q.id);
                        setReply(q.answer ?? '');
                      }}
                    >
                      <Reply aria-hidden className="size-4" />
                      {q.answer ? t('editAnswer') : t('answer')}
                    </Button>
                    <Button size="sm" variant="ghost" className="h-8 px-2" onClick={() => void toggleHidden(q)}>
                      {q.hidden ? <Eye aria-hidden className="size-4" /> : <EyeOff aria-hidden className="size-4" />}
                      {q.hidden ? t('show') : t('hide')}
                    </Button>
                  </div>
                )
              ) : null}
            </li>
          ))
        )}
      </ol>

      {canAsk ? (
        <form
          className="flex flex-col gap-2 border-t border-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void ask();
          }}
        >
          <label htmlFor="live-ask" className="text-sm font-medium">{host ? t('postLabel') : t('askLabel')}</label>
          <Textarea
            id="live-ask"
            rows={2}
            maxLength={LIVE_LIMITS.questionMax}
            value={text}
            placeholder={t('askPlaceholder')}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void ask();
              }
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{t('sendHint')}</span>
            <Button type="submit" size="sm" disabled={pending || !text.trim()}>
              <Send aria-hidden className="size-4" />
              {t('send')}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
