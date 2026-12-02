'use client';

import {
  InstructorCourseSchema,
  LiveQuizChoicesSchema,
  LiveQuizResultsSchema,
  type LiveActiveQuiz,
  type LiveQuizChoices,
  type LiveQuizResults,
} from '@obgyn/types';
import { Button, Input, Label, Select, toast } from '@obgyn/ui';
import { ListPlus, Loader2, Pencil, Rocket, Square } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { QuestionsDialog } from '@/components/instructor/editor/questions-dialog';
import { bffFetch } from '@/lib/client-fetch';
import { api } from '@/lib/instructor-api';
import { clock } from '@/lib/live';
import { errorMessage } from './schedule-dialog';

const DURATIONS = [60, 120, 180, 300, 600, 900, 1200];

/**
 * Instructor: launch one of the course's quizzes (the same QUIZ lessons and questions as the
 * curriculum), or create a new one on the spot with the curriculum's question editor.
 * Learners get a Start Quiz prompt at once; results arrive as they submit.
 */
export function HostQuizPanel({
  liveClassId,
  courseId,
  live,
  activeQuiz,
  now,
  presentCount,
  onChanged,
}: {
  liveClassId: string;
  courseId: string;
  live: boolean;
  activeQuiz: LiveActiveQuiz | null;
  now: number;
  presentCount: number | undefined;
  onChanged: () => void;
}) {
  const t = useTranslations('Live.hostQuiz');
  const tLive = useTranslations('Live');
  const tCommon = useTranslations('Common');
  const [choices, setChoices] = useState<LiveQuizChoices | null>(null);
  const [lessonId, setLessonId] = useState('');
  const [durationSec, setDurationSec] = useState(300);
  const [pending, setPending] = useState(false);
  const [creating, setCreating] = useState<{ chapterId: string; title: string } | null>(null);
  const [editing, setEditing] = useState<{ lessonId: string; title: string } | null>(null);
  const [lastLaunchId, setLastLaunchId] = useState<string | null>(null);
  const [results, setResults] = useState<LiveQuizResults | null>(null);

  const loadChoices = useCallback(async () => {
    try {
      const next = LiveQuizChoicesSchema.parse(await api('GET', `instructor/live-classes/${liveClassId}/quizzes`));
      setChoices(next);
      setLessonId((current) => current || next.quizzes.find((q) => q.questionCount > 0)?.lessonId || '');
    } catch {
      setChoices({ quizzes: [], chapters: [] });
    }
  }, [liveClassId]);

  useEffect(() => {
    void loadChoices();
  }, [loadChoices]);

  // Results of the running quiz (or the last one) refresh as submissions come in.
  const activeId = activeQuiz?.launchId ?? null;
  const resultsId = activeId ?? lastLaunchId;
  const submissions = activeQuiz?.submissions;
  useEffect(() => {
    if (activeId) setLastLaunchId(activeId);
  }, [activeId]);
  useEffect(() => {
    if (!resultsId) return;
    let active = true;
    // Uncached: new submissions must show at once.
    void bffFetch(`/api/proxy/instructor/quiz-launches/${resultsId}/results`)
      .then(async (res) => (res.ok ? LiveQuizResultsSchema.parse(await res.json()) : null))
      .then((body) => active && body && setResults(body))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [resultsId, submissions]);

  const launch = async () => {
    if (!lessonId) return;
    setPending(true);
    try {
      const started = (await api('POST', `instructor/live-classes/${liveClassId}/quiz-launches`, { lessonId, durationSec })) as LiveActiveQuiz;
      setLastLaunchId(started.launchId);
      toast.success(t('launched'));
      onChanged();
    } catch (error) {
      toast.error(errorMessage(tLive, error, tCommon('genericError')));
    } finally {
      setPending(false);
    }
  };

  const close = async () => {
    if (!activeQuiz) return;
    setPending(true);
    try {
      await api('POST', `instructor/quiz-launches/${activeQuiz.launchId}/close`);
      onChanged();
    } catch {
      toast.error(tCommon('genericError'));
    } finally {
      setPending(false);
    }
  };

  /** A new practice quiz in the curriculum (same API as the Curriculum tab), then its questions. */
  const create = async () => {
    if (!creating?.chapterId || !creating.title.trim()) return;
    setPending(true);
    try {
      const known = new Set(choices?.quizzes.map((q) => q.lessonId));
      const course = InstructorCourseSchema.parse(
        await api('POST', `instructor/chapters/${creating.chapterId}/lessons`, {
          title: creating.title.trim(),
          description: null,
          kind: 'QUIZ',
          isPreview: false,
          mediaAssetId: null,
          skippable: false,
          passPercent: 60,
          instructions: null,
          points: null,
          submissionKinds: [],
        }),
      );
      const fresh = course.chapters
        .find((c) => c.id === creating.chapterId)
        ?.lessons.find((l) => l.kind === 'QUIZ' && !known.has(l.id) && l.title === creating.title.trim());
      setCreating(null);
      await loadChoices();
      if (fresh) {
        setLessonId(fresh.id);
        setEditing({ lessonId: fresh.id, title: fresh.title });
      }
    } catch (error) {
      toast.error(errorMessage(tLive, error, tCommon('genericError')));
    } finally {
      setPending(false);
    }
  };

  const selected = choices?.quizzes.find((q) => q.lessonId === lessonId);
  const left = activeQuiz ? (new Date(activeQuiz.closesAt).getTime() - now) / 1000 : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
      {activeQuiz ? (
        <section aria-labelledby="active-quiz" className="flex flex-col gap-2 rounded-2xl border border-primary/40 bg-primary-light/40 p-3">
          <p id="active-quiz" className="text-xs font-semibold uppercase tracking-wide text-primary">{t('running')}</p>
          <p className="font-semibold">{activeQuiz.title}</p>
          <p className="text-sm tabular-nums" aria-live="off">
            {t('timeLeft', { time: clock(left) })} · {t('submitted', { count: activeQuiz.submissions ?? 0, present: presentCount ?? 0 })}
          </p>
          <Button variant="outline" size="sm" disabled={pending} onClick={() => void close()}>
            <Square aria-hidden className="size-4" />
            {t('close')}
          </Button>
        </section>
      ) : (
        <section aria-labelledby="launch-quiz" className="flex flex-col gap-3">
          <h3 id="launch-quiz" className="font-semibold">{t('launchTitle')}</h3>
          {!live ? <p className="text-sm text-muted-foreground">{t('startFirst')}</p> : null}
          {choices === null ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden className="size-4 animate-spin" />{tCommon('loading')}</p>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="live-quiz-pick">{t('pick')}</Label>
                <Select id="live-quiz-pick" value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
                  <option value="">{choices.quizzes.length ? t('pickPlaceholder') : t('noQuizzes')}</option>
                  {choices.quizzes.map((q) => (
                    <option key={q.lessonId} value={q.lessonId} disabled={q.questionCount === 0}>
                      {q.title} ({t('questionCount', { count: q.questionCount })}) · {q.chapterTitle}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="live-quiz-time">{t('duration')}</Label>
                <Select id="live-quiz-time" value={durationSec} onChange={(e) => setDurationSec(Number(e.target.value))}>
                  {DURATIONS.map((s) => (
                    <option key={s} value={s}>{t('minutes', { count: s / 60 })}</option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button disabled={!live || !lessonId || pending || !selected?.questionCount} onClick={() => void launch()}>
                  <Rocket aria-hidden className="size-4" />
                  {t('launch')}
                </Button>
                {selected ? (
                  <Button variant="outline" onClick={() => setEditing({ lessonId: selected.lessonId, title: selected.title })}>
                    <Pencil aria-hidden className="size-4" />
                    {t('editQuestions')}
                  </Button>
                ) : null}
              </div>
            </>
          )}
        </section>
      )}

      {choices && !activeQuiz ? (
        <section aria-labelledby="create-quiz" className="flex flex-col gap-2 border-t border-border pt-3">
          <h3 id="create-quiz" className="font-semibold">{t('createTitle')}</h3>
          {creating ? (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void create();
              }}
            >
              <Label htmlFor="new-quiz-title">{t('newTitle')}</Label>
              <Input id="new-quiz-title" maxLength={150} value={creating.title} onChange={(e) => setCreating({ ...creating, title: e.target.value })} />
              <Label htmlFor="new-quiz-chapter">{t('chapter')}</Label>
              <Select id="new-quiz-chapter" value={creating.chapterId} onChange={(e) => setCreating({ ...creating, chapterId: e.target.value })}>
                {choices.chapters.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </Select>
              <p className="text-xs text-muted-foreground">{t('createHint')}</p>
              <div className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setCreating(null)}>{tCommon('cancel')}</Button>
                <Button type="submit" size="sm" disabled={pending || !creating.title.trim() || !creating.chapterId}>{t('createAndAdd')}</Button>
              </div>
            </form>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="w-fit"
              disabled={choices.chapters.length === 0}
              onClick={() => setCreating({ chapterId: choices.chapters.at(-1)?.id ?? '', title: '' })}
            >
              <ListPlus aria-hidden className="size-4" />
              {t('create')}
            </Button>
          )}
        </section>
      ) : null}

      {results ? (
        <section aria-labelledby="quiz-results" className="flex flex-col gap-2 border-t border-border pt-3">
          <h3 id="quiz-results" className="font-semibold">{t('results', { title: results.title })}</h3>
          <p className="text-sm text-muted-foreground">
            {results.averageScore === null ? t('noSubmissions') : t('average', { score: results.averageScore, count: results.rows.length })}
          </p>
          {results.rows.length ? (
            <ul className="flex flex-col divide-y divide-border rounded-xl border border-border text-sm">
              {results.rows.map((r) => (
                <li key={r.userId} className="flex items-center justify-between gap-2 px-3 py-1.5">
                  <span className="truncate">{r.displayName}</span>
                  <span className={`tabular-nums font-medium ${r.passed ? 'text-success' : 'text-amber-700 dark:text-amber-300'}`}>{r.scorePercent}%</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {editing ? (
        <QuestionsDialog
          lessonId={editing.lessonId}
          lessonTitle={editing.title}
          locked={false}
          courseId={courseId}
          onClose={() => {
            setEditing(null);
            void loadChoices();
          }}
        />
      ) : null}
    </div>
  );
}
