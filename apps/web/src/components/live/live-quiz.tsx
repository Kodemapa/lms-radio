'use client';

import { LIVE_TAB_CHANNEL, LiveQuizPaperSchema, liveClassWindowName, QuizResultSchema, type LiveQuizPaper, type LiveTabMessage } from '@obgyn/types';
import { Button, Watermark } from '@obgyn/ui';
import { CheckCircle2, Clock, Undo2, XCircle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/instructor/confirm-dialog';
import { ExamQuestions } from '@/components/player/exam-questions';
import { bffFetch } from '@/lib/client-fetch';
import { api } from '@/lib/instructor-api';
import { clock, useServerClock } from '@/lib/live';
import { errorMessage } from './schedule-dialog';

/** Seconds the result stays on screen before we try to switch back to the class. */
const RETURN_AFTER_MS = 4000;

/** Uncached read of the paper (the result must show right after submitting). */
export async function fetchPaper(launchId: string): Promise<LiveQuizPaper | null> {
  const res = await bffFetch(`/api/proxy/learn/quiz-launches/${launchId}`).catch(() => null);
  return res?.ok ? LiveQuizPaperSchema.parse(await res.json()) : null;
}

function post(message: LiveTabMessage) {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(LIVE_TAB_CHANNEL);
  channel.postMessage(message);
  channel.close();
}

/**
 * The live quiz. Answers survive a reload; at 0:00 they are submitted automatically.
 *
 * `embedded` (the web classroom): shown in the classroom's side panel, beside the meeting, in
 * the same tab; "Back to the class" calls `onClose`.
 * Otherwise (its own page, e.g. an old link): after submitting, the learner is sent back to the
 * classroom tab where the browser allows (window.opener + window.close).
 */
export function LiveQuiz({ initial, embedded = false, onClose }: { initial: LiveQuizPaper; embedded?: boolean; onClose?: () => void }) {
  const t = useTranslations('Live.quizTab');
  const tLive = useTranslations('Live');
  const tExam = useTranslations('Exam');
  const locale = useLocale();
  const [paper, setPaper] = useState(initial);
  const now = useServerClock(paper.serverNow);
  const storageKey = `live-quiz:${paper.launchId}`;
  const [answers, setAnswers] = useState<Record<string, string[]>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      return JSON.parse(window.localStorage.getItem(storageKey) ?? '{}') as Record<string, string[]>;
    } catch {
      return {};
    }
  });
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [returnFailed, setReturnFailed] = useState(false);
  /** Opened from the classroom (Start Quiz), so we can switch back to it. Known after mount. */
  const [hasOpener, setHasOpener] = useState(false);
  useEffect(() => setHasOpener(!embedded && !!window.opener), [embedded]);
  const submitted = useRef(!!initial.result);
  const left = (new Date(paper.closesAt).getTime() - now) / 1000;

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(answers));
    } catch {
      // private mode: answers stay in memory
    }
  }, [answers, storageKey]);

  const returnToClass = useCallback(() => {
    if (embedded) {
      onClose?.();
      return;
    }
    post({ type: 'return-to-class', liveClassId: paper.liveClassId });
    const opener = window.opener as Window | null;
    let openerAlive = false;
    try {
      openerAlive = !!opener && !opener.closed && opener.name === liveClassWindowName(paper.liveClassId);
      if (openerAlive) opener!.focus();
    } catch {
      openerAlive = false;
    }
    // Scripts may close tabs they opened: the browser then shows the classroom tab again.
    window.close();
    // Still here (opened by hand, or the browser kept it): explain how to get back.
    window.setTimeout(() => setReturnFailed(true), 400);
  }, [paper.liveClassId, embedded, onClose]);

  const submit = useCallback(async () => {
    if (submitted.current) return;
    submitted.current = true;
    setPending(true);
    setError(null);
    try {
      const result = QuizResultSchema.parse(await api('POST', `learn/quiz-launches/${paper.launchId}/submit`, { answers: answersRef.current }));
      try {
        window.localStorage.removeItem(storageKey);
        window.localStorage.removeItem(`${storageKey}:nav`);
      } catch {
        // ignore
      }
      post({ type: 'quiz-submitted', launchId: paper.launchId, liveClassId: paper.liveClassId, scorePercent: result.scorePercent });
      const fresh = await fetchPaper(paper.launchId);
      if (fresh) setPaper(fresh);
    } catch (err) {
      submitted.current = false;
      setError(errorMessage(tLive, err, t('submitFailed')));
      // Already submitted (e.g. in another window): show what was saved.
      const fresh = await fetchPaper(paper.launchId);
      if (fresh?.result) {
        submitted.current = true;
        setPaper(fresh);
      }
    } finally {
      setPending(false);
    }
  }, [paper.launchId, paper.liveClassId, storageKey, t, tLive]);

  // Timer: submit whatever is answered at 0:00.
  useEffect(() => {
    if (!paper.result && !paper.closed && left <= 0) void submit();
  }, [left, paper.result, paper.closed, submit]);

  // After submitting, go back to the class on our own (only when this tab was opened from it).
  useEffect(() => {
    if (!paper.result || !hasOpener) return;
    const timer = window.setTimeout(returnToClass, RETURN_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [paper.result, hasOpener, returnToClass]);

  const toggle = (questionId: string, optionId: string, multiple: boolean) =>
    setAnswers((current) => {
      const selected = current[questionId] ?? [];
      const next = multiple ? (selected.includes(optionId) ? selected.filter((id) => id !== optionId) : [...selected, optionId]) : [optionId];
      return { ...current, [questionId]: next };
    });
  const unanswered = paper.questions.filter((q) => !answers[q.id]?.length).length;
  const result = paper.result;

  return (
    <div className={embedded ? 'relative flex w-full flex-col gap-4 p-3' : 'relative mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 p-4 md:p-6'}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-accent-deep">{t('kicker', { title: paper.liveClassTitle })}</p>
          {embedded ? <h2 className="text-xl font-bold">{paper.title}</h2> : <h1 className="text-2xl font-bold">{paper.title}</h1>}
          <p className="text-sm text-muted-foreground">{tExam('passMark', { percent: paper.passPercent })}</p>
        </div>
        {!result && !paper.closed ? (
          <p
            role="timer"
            aria-label={t('timeLeftLabel')}
            className={`flex items-center gap-2 rounded-full px-4 py-2 text-lg font-semibold tabular-nums ${left < 30 ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-100' : 'bg-primary-light text-primary'}`}
          >
            <Clock aria-hidden className="size-5" />
            {clock(left)}
          </p>
        ) : null}
      </header>

      {result ? (
        <section
          role="status"
          className={`flex flex-col gap-3 rounded-2xl p-5 ${result.passed ? 'bg-green-50 text-green-900 dark:bg-green-900/30 dark:text-green-100' : 'bg-amber-50 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100'}`}
        >
          <p className="flex items-center gap-2 text-lg font-semibold">
            {result.passed ? <CheckCircle2 aria-hidden className="size-6" /> : <XCircle aria-hidden className="size-6" />}
            {t('score', { score: result.scorePercent })}
          </p>
          <p className="text-sm">{paper.closed ? t('reviewBelow') : t('reviewLater')}</p>
        </section>
      ) : paper.closed ? (
        <p role="status" className="rounded-2xl bg-muted p-5">{t('closed')}</p>
      ) : (
        <div className="relative">
          <ExamQuestions
            questions={paper.questions}
            answers={answers}
            onToggle={toggle}
            onClear={(questionId) => setAnswers((current) => ({ ...current, [questionId]: [] }))}
            navKey={`${storageKey}:nav`}
            disabled={pending}
            onSubmit={() => setConfirming(true)}
            submitLabel={pending ? t('submitting') : t('submit')}
            submitDisabled={pending}
            footer={error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
          />
          <Watermark lines={[paper.watermark.displayName, `u:${paper.watermark.userRef} s:${paper.watermark.sessionRef}`]} />
        </div>
      )}

      {result && paper.closed && result.questions.length ? (
        <ol className="flex flex-col gap-3">
          {paper.questions.map((q, i) => {
            const graded = result.questions.find((r) => r.questionId === q.id);
            return (
              <li key={q.id} className="surface p-4 text-sm">
                <p className="mb-2 font-semibold">{i + 1}. {q.text}</p>
                <ul className="flex flex-col gap-1">
                  {q.options.map((o) => {
                    const correct = graded?.correctOptionIds.includes(o.id);
                    const picked = graded?.selectedOptionIds.includes(o.id);
                    return (
                      <li key={o.id} className={`rounded-lg border px-3 py-1.5 ${correct ? 'border-green-600' : picked ? 'border-destructive' : 'border-border'}`}>
                        {o.text}
                        {correct ? <span className="ms-2 text-xs text-green-700 dark:text-green-300">{t('correct')}</span> : null}
                        {picked && !correct ? <span className="ms-2 text-xs text-destructive">{t('yourChoice')}</span> : null}
                      </li>
                    );
                  })}
                </ul>
                {graded?.explanation ? <p className="mt-2 rounded-lg bg-muted p-2">{graded.explanation}</p> : null}
              </li>
            );
          })}
        </ol>
      ) : null}

      <div className="flex flex-col items-start gap-2 border-t border-border pt-4">
        <Button variant={result || paper.closed ? 'default' : 'outline'} onClick={returnToClass}>
          <Undo2 aria-hidden className="size-4" />
          {embedded ? t('backToClass') : t('return')}
        </Button>
        {result && hasOpener ? <p className="text-sm text-muted-foreground">{t('returningSoon')}</p> : null}
        {embedded ? null : returnFailed ? (
          <p role="status" className="text-sm">
            {t('returnFailed')}{' '}
            <a href={`/${locale}/live/${paper.liveClassId}`} className="font-medium text-primary underline">{t('openClassHere')}</a>
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">{t('meetingKeepsRunning')}</p>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={tExam('submitConfirmTitle')}
        body={unanswered > 0 ? tExam('submitConfirmUnanswered', { count: unanswered }) : tExam('submitConfirmBody')}
        confirmLabel={t('submit')}
        confirmVariant="default"
        onConfirm={submit}
      />
    </div>
  );
}
