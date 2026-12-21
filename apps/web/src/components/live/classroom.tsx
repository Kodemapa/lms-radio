'use client';

import {
  LIVE_ATTENDANCE,
  LIVE_TAB_CHANNEL,
  LiveJoinSchema,
  liveClassWindowName,
  type LiveActiveQuiz,
  type LiveClassroom as LiveClassroomData,
  type LiveJoin,
  type LiveTabMessage,
} from '@obgyn/types';
import { Button, ProtectedSurface, Tabs, TabsContent, TabsList, TabsTrigger, toast } from '@obgyn/ui';
import {
  ArrowLeft,
  CalendarClock,
  ClipboardList,
  ExternalLink,
  MonitorSmartphone,
  LogIn,
  LogOut,
  Maximize2,
  MessageSquare,
  Minimize2,
  PhoneOff,
  Play,
  Users,
  WifiOff,
} from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/instructor/confirm-dialog';
import { CubeLoader } from '@/components/layout/page-loader';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/instructor-api';
import { clock, useLiveState, useServerClock } from '@/lib/live';
import { AttendanceTable } from './attendance-table';
import { HostQuizPanel } from './host-quiz-panel';
import { fetchPaper, LiveQuiz } from './live-quiz';
import { LiveStatusBadge } from './live-status';
import { MockStage, ZoomStage, type MeetingHandle } from './meeting-stage';
import { QaPanel } from './qa-panel';
import { errorMessage } from './schedule-dialog';

type Phase = 'idle' | 'joining' | 'in' | 'left' | 'error';

interface DocumentPolicy {
  allowsFeature(feature: string): boolean;
}

/**
 * Camera and microphone are allowed only on /live pages (Permissions-Policy in next.config.ts),
 * and a browser applies that header only when a page is loaded in full. Arriving here through
 * an in-app link or a notification keeps the previous page's policy (camera=(), microphone=()),
 * so Zoom could not open the camera or microphone. Reload the page once in that case.
 * Only Chromium browsers enforce (and expose) the policy; elsewhere there is nothing to do.
 */
function useLivePagePolicy(liveClassId: string, host: boolean) {
  useEffect(() => {
    const doc = document as Document & { permissionsPolicy?: DocumentPolicy; featurePolicy?: DocumentPolicy };
    const policy = doc.permissionsPolicy ?? doc.featurePolicy;
    if (!policy) return;
    // The host may also share their screen.
    const needed = host ? ['camera', 'microphone', 'display-capture'] : ['camera', 'microphone'];
    const key = `live-policy-reload:${liveClassId}`;
    let blocked = false;
    try {
      blocked = needed.some((feature) => !policy.allowsFeature(feature));
    } catch {
      return;
    }
    try {
      if (!blocked) {
        sessionStorage.removeItem(key);
        return;
      }
      // Reload once only: if the page still says no, a browser setting blocks it.
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch {
      // Storage unavailable: still reload once (the second load has the right policy).
    }
    window.location.reload();
  }, [liveClassId, host]);
}

/**
 * The live classroom: the meeting on the left (Zoom inside the page, or the development
 * mock), real-time Q&A on the right, and for the course team the quiz launcher and live
 * attendance. Learners get a Start Quiz prompt that opens the quiz in a new tab.
 */
export function Classroom({ data }: { data: LiveClassroomData }) {
  const t = useTranslations('Live');
  const tCommon = useTranslations('Common');
  const format = useFormatter();
  const host = data.role === 'HOST';
  const cls = data.liveClass;
  const { state, connected, fatal, refresh } = useLiveState(cls.id);
  const now = useServerClock(state?.serverNow);
  const status = state?.status ?? cls.status;
  const [phase, setPhase] = useState<Phase>('idle');
  const [join, setJoin] = useState<LiveJoin | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [tab, setTab] = useState('qa');
  /** Learner: the quiz open in the side panel, beside the meeting (same tab). */
  const [quizLaunchId, setQuizLaunchId] = useState<string | null>(null);
  const [expanded, setExpanded] = useBigScreen();
  const stage = useRef<MeetingHandle>(null);
  useLivePagePolicy(cls.id, host);

  // The quiz tab finds this tab by name (Return to Live Class) and messages it.
  useEffect(() => {
    window.name = liveClassWindowName(cls.id);
  }, [cls.id]);

  const leaveMeeting = useCallback(
    async (next: Phase = 'left') => {
      await stage.current?.leave().catch(() => undefined);
      setJoin(null);
      setPhase(next);
      if (!host) await api('POST', `learn/live-classes/${cls.id}/leave`).catch(() => undefined);
    },
    [cls.id, host],
  );

  const joinMeeting = useCallback(async () => {
    setJoinError(null);
    setPhase('joining');
    try {
      setJoin(LiveJoinSchema.parse(await api('POST', `learn/live-classes/${cls.id}/join`)));
    } catch (error) {
      setPhase('error');
      setJoinError(errorMessage(t, error, t('joinFailed')));
    }
  }, [cls.id, t]);

  // The class ended (by the instructor or Zoom): leave the meeting here too.
  useEffect(() => {
    if ((status === 'ENDED' || status === 'CANCELLED') && join) void leaveMeeting('idle');
  }, [status, join, leaveMeeting]);

  // Attendance heartbeat from this tab only, while in the meeting (staff aren't counted).
  useEffect(() => {
    if (phase !== 'in' || host || status !== 'LIVE') return;
    const beat = () =>
      void api('POST', `learn/live-classes/${cls.id}/heartbeat`, { inMeeting: true }).catch(
        () => undefined,
      );
    beat();
    const timer = window.setInterval(beat, LIVE_ATTENDANCE.heartbeatSec * 1000);
    // Closing or reloading the tab: record the leave time (a beacon survives unload).
    const onHide = () =>
      navigator.sendBeacon(
        `/api/proxy/learn/live-classes/${cls.id}/leave`,
        new Blob(['{}'], { type: 'application/json' }),
      );
    window.addEventListener('pagehide', onHide);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', onHide);
    };
  }, [phase, host, status, cls.id]);

  // Messages from this class's quiz tab.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(LIVE_TAB_CHANNEL);
    channel.onmessage = (event: MessageEvent<LiveTabMessage>) => {
      const message = event.data;
      if (message?.liveClassId !== cls.id) return;
      if (message.type === 'quiz-submitted') {
        toast.success(t('quizPrompt.submittedToast', { score: message.scorePercent }));
        refresh();
      }
      if (message.type === 'return-to-class') window.focus();
    };
    return () => channel.close();
  }, [cls.id, refresh, t]);

  const startClass = async () => {
    setBusy(true);
    try {
      await api('POST', `instructor/live-classes/${cls.id}/start`);
      refresh();
      // A pasted Zoom link: the instructor hosts in their Zoom app ("Host in Zoom").
      if (!cls.zoomLink) await joinMeeting();
    } catch (error) {
      toast.error(errorMessage(t, error, tCommon('genericError')));
    } finally {
      setBusy(false);
    }
  };

  const endClass = async () => {
    try {
      await api('POST', `instructor/live-classes/${cls.id}/end`);
      await leaveMeeting('idle');
      refresh();
      toast.success(t('toast.ended'));
    } catch (error) {
      toast.error(errorMessage(t, error, tCommon('genericError')));
    }
  };

  const onStageEvent = useCallback(
    (event: 'joined' | 'left' | 'error', detail?: string) => {
      if (event === 'joined') setPhase('in');
      if (event === 'left') {
        setJoin(null);
        setPhase((current) => (current === 'idle' ? current : 'left'));
      }
      if (event === 'error') {
        setJoin(null);
        setPhase('error');
        setJoinError(detail ? t('zoomError', { reason: detail }) : t('joinFailed'));
      }
    },
    [t],
  );

  if (fatal) {
    return (
      <div className="m-auto flex max-w-md flex-col items-center gap-3 surface p-8 text-center">
        <p>{t('noAccess')}</p>
        <Link href="/account/learning" className="font-medium text-primary hover:underline">
          {tCommon('back')}
        </Link>
      </div>
    );
  }

  const elapsed = state?.startedAt ? (now - new Date(state.startedAt).getTime()) / 1000 : 0;
  const startsAt = new Date(cls.startsAt);
  const activeQuiz = state?.activeQuiz ?? null;
  const backHref = host
    ? `/instructor/courses/${cls.courseId}?tab=live`
    : cls.lessonId
      ? `/learn/${cls.courseSlug}/${cls.lessonId}`
      : '/account/learning';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Class bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card/70 px-3 py-2 backdrop-blur lg:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href={backHref}
            aria-label={t('backLabel')}
            className="flex size-9 shrink-0 items-center justify-center rounded-full border border-border hover:border-primary hover:text-primary"
          >
            <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold sm:text-lg">{cls.title}</h1>
            <p className="truncate text-xs text-muted-foreground">{cls.courseTitle}</p>
          </div>
          <LiveStatusBadge status={status} label={t(`status.${status}`)} />
          {status === 'LIVE' ? (
            <span className="hidden text-sm tabular-nums text-muted-foreground sm:inline">
              {clock(elapsed)}
            </span>
          ) : null}
          {!connected ? (
            <span
              role="status"
              className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300"
            >
              <WifiOff aria-hidden className="size-4" />
              {t('reconnecting')}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {join ? (
            <Button size="sm" variant="outline" onClick={() => setExpanded(true)}>
              <Maximize2 aria-hidden className="size-4" />
              {t('fullScreen')}
            </Button>
          ) : null}
          {host && cls.zoomLink && status !== 'ENDED' && status !== 'CANCELLED' ? (
            <Button asChild size="sm" variant="outline" title={t('hostInZoomHint')}>
              <a href={cls.zoomLink} target="_blank" rel="noopener noreferrer">
                <ExternalLink aria-hidden className="size-4" />
                {t('hostInZoom')}
              </a>
            </Button>
          ) : null}
          {phase === 'in' ? (
            <Button variant="outline" size="sm" onClick={() => void leaveMeeting()}>
              <LogOut aria-hidden className="size-4" />
              {t('leave')}
            </Button>
          ) : null}
          {host && status === 'SCHEDULED' ? (
            <Button size="sm" disabled={busy} onClick={() => void startClass()}>
              <Play aria-hidden className="size-4" />
              {t('start')}
            </Button>
          ) : null}
          {host && status === 'LIVE' ? (
            <Button size="sm" variant="destructive" onClick={() => setConfirmEnd(true)}>
              <PhoneOff aria-hidden className="size-4" />
              {t('end')}
            </Button>
          ) : null}
        </div>
      </div>

      <div
        className={`grid min-h-0 flex-1 grid-cols-1 gap-3 p-3 lg:p-4 ${quizLaunchId ? 'lg:grid-cols-[minmax(0,1fr)_minmax(380px,560px)]' : 'lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]'}`}
      >
        {/* Meeting */}
        <section
          aria-label={t('meetingLabel')}
          className={
            expanded
              ? 'fixed inset-0 z-[70] flex overflow-hidden bg-[#1d1726] text-white'
              : 'relative flex min-h-[55vh] overflow-hidden rounded-3xl border border-border bg-[#1d1726] text-white lg:min-h-0'
          }
        >
          {expanded ? (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="absolute end-3 top-3 z-[75] flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-sm font-medium text-white hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-white"
            >
              <Minimize2 aria-hidden className="size-4" />
              {t('exitFullScreen')}
            </button>
          ) : null}
          {/* CLAUDE.md rule 3: the moving user watermark over the meeting. For learners the
              capture shield also blanks the meeting on screenshot keys, printing and when the
              window is not active (audio keeps playing). A browser can't block an OS-level
              screenshot or recording; the desktop and mobile apps do (rule 4). */}
          <ProtectedSurface
            className="flex size-full"
            shield={!host}
            watermarkLines={[
              data.watermark.displayName,
              `u:${data.watermark.userRef} s:${data.watermark.sessionRef}`,
            ]}
            shieldMessages={{ inactive: t('shieldInactive'), capture: t('shieldCapture'), print: t('shieldPrint') }}
          >
          {join?.mode === 'ZOOM' ? (
            <ZoomStage ref={stage} join={join} onEvent={onStageEvent} />
          ) : null}
          {join?.mode === 'MOCK' ? (
            <MockStage
              ref={stage}
              liveClassId={cls.id}
              join={join}
              hostName={cls.hostName}
              startedAt={state?.startedAt ?? null}
              now={now}
              onEvent={onStageEvent}
            />
          ) : null}
          {!join ? (
            <div className="m-auto flex max-w-md flex-col items-center gap-4 p-8 text-center">
              {status === 'SCHEDULED' ? (
                <>
                  <CalendarClock aria-hidden className="size-10 text-accent" />
                  <p className="text-lg font-semibold">{t('waitingTitle')}</p>
                  <p className="text-sm text-white/75">
                    {t('startsAt', {
                      when: format.dateTime(startsAt, {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                        hour: 'numeric',
                        minute: '2-digit',
                      }),
                    })}
                  </p>
                  <p className="text-sm text-white/75">
                    {host ? t('waitingHost') : t('waitingLearner')}
                  </p>
                  {!data.canJoinHere ? <p className="text-sm font-medium text-amber-200">{t('appRequiredBody')}</p> : null}
                  {!host && cls.registrationMode !== 'OFF' ? (
                    <Link
                      href={`/live/${cls.id}/register`}
                      className="text-sm font-medium text-accent underline underline-offset-4"
                    >
                      {t('registration.manage')}
                    </Link>
                  ) : null}
                </>
              ) : status === 'LIVE' && !data.canJoinHere ? (
                <>
                  <MonitorSmartphone aria-hidden className="size-10 text-accent" />
                  <p className="text-lg font-semibold">{t('appRequiredTitle')}</p>
                  <p className="text-sm text-white/75">{t('appRequiredBody')}</p>
                </>
              ) : status === 'LIVE' ? (
                <>
                  <p className="text-lg font-semibold">
                    {phase === 'left' ? t('youLeft') : t('readyTitle')}
                  </p>
                  {phase === 'error' && joinError ? (
                    <p role="alert" className="text-sm text-red-200">
                      {joinError}
                    </p>
                  ) : null}
                  <Button
                    size="lg"
                    disabled={phase === 'joining'}
                    onClick={() => void joinMeeting()}
                  >
                    <LogIn aria-hidden className="size-5" />
                    {phase === 'joining'
                      ? t('joining')
                      : phase === 'left' || phase === 'error'
                        ? t('rejoin')
                        : t('join')}
                  </Button>
                  <p className="text-xs text-white/60">{t('joinHint')}</p>
                </>
              ) : (
                <>
                  <p className="text-lg font-semibold">
                    {status === 'CANCELLED' ? t('cancelledTitle') : t('endedTitle')}
                  </p>
                  {status === 'CANCELLED' && cls.cancelReason ? (
                    <p className="text-sm text-white/75">
                      {t('cancelledBecause', { reason: cls.cancelReason })}
                    </p>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
          {/* Starting or joining: the meeting SDK downloads and connects, which takes a few
              seconds. The global cube loader covers the panel until Zoom is on screen. */}
          {phase === 'joining' || busy ? (
            <div
              role="status"
              aria-live="polite"
              className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-[#1d1726]/95"
            >
              <CubeLoader className="size-20" />
              <p className="text-sm font-medium text-white/85">{join ? t('connecting') : t('joining')}</p>
            </div>
          ) : null}
          </ProtectedSurface>
        </section>

        {/* Side panel */}
        <aside
          aria-label={t('panelLabel')}
          className="flex min-h-[420px] flex-col overflow-hidden surface lg:min-h-0"
        >
          {!host && quizLaunchId ? (
            <EmbeddedQuiz key={quizLaunchId} launchId={quizLaunchId} onClose={() => setQuizLaunchId(null)} />
          ) : !host ? (
            <>
              <h2 className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-3 font-semibold">
                <MessageSquare aria-hidden className="size-4 text-primary" />
                {t('tabs.qa')}
              </h2>
              <QaPanel
                liveClassId={cls.id}
                questions={state?.questions ?? []}
                host={false}
                canAsk={status === 'LIVE' || status === 'SCHEDULED'}
                onChanged={refresh}
              />
            </>
          ) : (
            <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
              <TabsList className="m-2 shrink-0">
                <TabsTrigger value="qa" className="inline-flex flex-1 items-center justify-center">
                  <MessageSquare aria-hidden className="me-1.5 size-4" />
                  {t('tabs.qa')}
                </TabsTrigger>
                {host ? (
                  <TabsTrigger
                    value="quiz"
                    className="inline-flex flex-1 items-center justify-center"
                  >
                    <ClipboardList aria-hidden className="me-1.5 size-4" />
                    {t('tabs.quiz')}
                  </TabsTrigger>
                ) : null}
                {host ? (
                  <TabsTrigger
                    value="people"
                    className="inline-flex flex-1 items-center justify-center"
                  >
                    <Users aria-hidden className="me-1.5 size-4" />
                    {t('tabs.people')}
                    {state?.presentCount !== undefined ? (
                      <span className="ms-1 tabular-nums">({state.presentCount})</span>
                    ) : null}
                  </TabsTrigger>
                ) : null}
              </TabsList>
              <TabsContent
                value="qa"
                className="mt-0 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
              >
                <QaPanel
                  liveClassId={cls.id}
                  questions={state?.questions ?? []}
                  host={host}
                  canAsk={status === 'LIVE' || status === 'SCHEDULED'}
                  onChanged={refresh}
                />
              </TabsContent>
              {host ? (
                <TabsContent
                  value="quiz"
                  className="mt-0 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
                >
                  <HostQuizPanel
                    liveClassId={cls.id}
                    courseId={cls.courseId}
                    live={status === 'LIVE'}
                    activeQuiz={activeQuiz}
                    now={now}
                    presentCount={state?.presentCount}
                    onChanged={refresh}
                  />
                </TabsContent>
              ) : null}
              {host ? (
                <TabsContent
                  value="people"
                  className="mt-0 min-h-0 flex-1 overflow-y-auto p-3 data-[state=inactive]:hidden"
                >
                  {tab === 'people' ? (
                    <AttendanceTable
                      liveClassId={cls.id}
                      refreshMs={status === 'LIVE' ? 15_000 : undefined}
                    />
                  ) : null}
                </TabsContent>
              ) : null}
            </Tabs>
          )}
        </aside>
      </div>

      {!host && activeQuiz && !activeQuiz.submitted && quizLaunchId !== activeQuiz.launchId ? (
        <QuizPrompt
          quiz={activeQuiz}
          now={now}
          onStart={() => {
            // The quiz opens in the side panel: leave full screen so it can be seen.
            setExpanded(false);
            setQuizLaunchId(activeQuiz.launchId);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={confirmEnd}
        onOpenChange={setConfirmEnd}
        title={t('endTitle')}
        body={t('endBody')}
        confirmLabel={t('end')}
        onConfirm={endClass}
      />
    </div>
  );
}

/**
 * Learner: a quiz was launched. Start Quiz opens it in the side panel, beside the meeting, in
 * this same tab (the meeting and attendance keep running).
 */
function QuizPrompt({ quiz, now, onStart }: { quiz: LiveActiveQuiz; now: number; onStart: () => void }) {
  const t = useTranslations('Live.quizPrompt');
  const [minimised, setMinimised] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const left = (new Date(quiz.closesAt).getTime() - now) / 1000;

  // Arrives while the learner may be looking elsewhere: move focus to it once, and mark the tab title.
  useEffect(() => {
    button.current?.focus({ preventScroll: true });
    const original = document.title;
    if (document.visibilityState === 'hidden')
      document.title = `● ${t('titleBadge')} · ${original}`;
    const restore = () => {
      if (document.visibilityState === 'visible') document.title = original;
    };
    document.addEventListener('visibilitychange', restore);
    return () => {
      document.removeEventListener('visibilitychange', restore);
      document.title = original;
    };
  }, [quiz.launchId, t]);

  if (left <= 0) return null;
  if (minimised) {
    return (
      <button
        type="button"
        onClick={() => setMinimised(false)}
        className="fixed bottom-4 end-4 z-[80] flex items-center gap-2 rounded-full bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-xl"
      >
        <ClipboardList aria-hidden className="size-4" />
        {t('pill', { time: clock(left) })}
      </button>
    );
  }
  return (
    <div
      role="alertdialog"
      aria-modal="false"
      aria-labelledby="quiz-prompt-title"
      aria-describedby="quiz-prompt-body"
      className="fixed bottom-4 end-4 z-[80] w-[min(92vw,380px)] rounded-3xl border border-primary/40 bg-card p-5 shadow-2xl motion-safe:animate-in motion-safe:slide-in-from-bottom-4"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-accent-deep">
          {t('kicker')}
        </p>
        <button
          type="button"
          onClick={() => setMinimised(true)}
          className="-me-2 -mt-1 rounded-full px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-primary-light hover:text-primary"
        >
          {t('later')}
        </button>
      </div>
      <p id="quiz-prompt-title" className="mt-1 text-lg font-semibold">
        {quiz.title}
      </p>
      <p id="quiz-prompt-body" className="mt-1 text-sm text-muted-foreground">
        {t('body', { count: quiz.questionCount, time: clock(left) })}
      </p>
      <Button ref={button} size="lg" className="mt-4 w-full" onClick={onStart}>
        {t('start')}
      </Button>
      <p className="mt-2 text-xs text-muted-foreground">{t('besideHint')}</p>
    </div>
  );
}

/** The quiz paper, loaded and shown in the classroom's side panel. */
function EmbeddedQuiz({ launchId, onClose }: { launchId: string; onClose: () => void }) {
  const t = useTranslations('Live.quizTab');
  const tCommon = useTranslations('Common');
  const [paper, setPaper] = useState<Awaited<ReturnType<typeof fetchPaper>> | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void fetchPaper(launchId).then((loaded) => active && setPaper(loaded));
    return () => {
      active = false;
    };
  }, [launchId]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {paper === undefined ? (
        <div role="status" className="m-auto flex flex-col items-center gap-3 p-6">
          <CubeLoader className="size-16" />
          <p className="text-sm text-muted-foreground">{tCommon('loading')}</p>
        </div>
      ) : paper === null ? (
        <div className="m-auto flex flex-col items-center gap-3 p-6 text-center">
          <p role="alert" className="text-sm">{t('loadFailed')}</p>
          <Button size="sm" variant="outline" onClick={onClose}>{t('backToClass')}</Button>
        </div>
      ) : (
        <LiveQuiz initial={paper} embedded onClose={onClose} />
      )}
    </div>
  );
}

/**
 * Full screen for the meeting: the meeting panel covers the window, and the browser goes full
 * screen where it allows. Leaving the browser's full screen (Escape) leaves it here too.
 */
function useBigScreen(): [boolean, (on: boolean) => void] {
  const [expanded, setExpandedState] = useState(false);

  const set = useCallback((on: boolean) => {
    setExpandedState(on);
    try {
      if (on && !document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => undefined);
      if (!on && document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
    } catch {
      // Full screen not allowed: the panel still fills the window.
    }
  }, []);

  useEffect(() => {
    if (!expanded) return;
    const onChange = () => {
      if (!document.fullscreenElement) setExpandedState(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.fullscreenElement) setExpandedState(false);
    };
    document.addEventListener('fullscreenchange', onChange);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [expanded]);

  return [expanded, set];
}
