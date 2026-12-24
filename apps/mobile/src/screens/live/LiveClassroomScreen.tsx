import {
  LIVE_ATTENDANCE,
  LIVE_POLL_WAIT_MS,
  type LiveClassroom,
  type LiveClassroomState,
  type LiveJoin,
  type LiveQuizChoices,
  type LiveQuizResults,
} from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  ClipboardCheck,
  ExternalLink,
  Eye,
  EyeOff,
  MessageSquare,
  Play,
  Send,
  Square,
  Users,
  WifiOff,
  X,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { liveApi } from '../../api/endpoints';
import { instructorApi } from '../../api/instructor-endpoints';
import { AppScrollView } from '../../components/AppScrollView';
import {
  AppBackdrop,
  AppButton,
  AppInput,
  Badge,
  Banner,
  Card,
  LoadingView,
  Screen,
} from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { radii, spacing, usePalette } from '../../theme/tokens';
import { formatClock, formatDateTime } from '../../utils/format';
import {
  classActivitiesAvailable,
  hideMeetingQuizPrompt,
  onClassActivitiesToggle,
  onMeetingQuizStart,
  returnToMeeting,
  setClassActivities,
  setClassActivitiesBadge,
  setClassActivitiesOpen,
  showMeetingQuizPrompt,
} from '../../../modules/live-watermark';
import {
  classActivitiesBadge,
  getClassActivities,
  qaSignature as computeQaSignature,
  resetClassActivities,
  updateClassActivities,
  useClassActivities,
} from './classActivitiesStore';
import { LiveMessageText } from './LiveMessageText';
import { LiveQuizPanel, LiveQuizPrompt } from './LiveQuizPanel';
import { toast } from '../../components/Toast';
import { markLiveAlertSeen, setClassroomTapHandler, showLiveAlert } from '../../notifications/liveAlerts';
import { LivePill, LiveStatusBadge } from './LiveStatusBadge';
import { LIVE, liveErrorMessage } from './liveText';
import { checkZoomCompatibility, validateZoomJoinParams } from './NativeZoomSession';
import { ZoomMeetingStage, type ZoomSessionStatus } from './ZoomMeetingStage';

type Props = NativeStackScreenProps<AppStackParamList, 'LiveClassroom'>;

export function LiveClassroomScreen({ route, navigation }: Props) {
  const { liveClassId } = route.params;
  const palette = usePalette();
  const insets = useSafeAreaInsets();

  const [classroom, setClassroom] = useState<LiveClassroom | null>(null);
  const [state, setState] = useState<LiveClassroomState | null>(null);
  const [joinInfo, setJoinInfo] = useState<LiveJoin | null>(null);
  const [inMeeting, setInMeeting] = useState(false);
  const [joining, setJoining] = useState(false);
  const [zoomStatus, setZoomStatus] = useState<ZoomSessionStatus>('idle');
  /** Left the meeting (Rejoin), and why joining failed: shown on the stage, as on desktop. */
  const [left, setLeft] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  /** The live-state poll is failing: "Reconnecting…". */
  const [connected, setConnected] = useState(true);
  const [questionText, setQuestionText] = useState('');
  const [sendingQ, setSendingQ] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Host controls state
  const [hostBusy, setHostBusy] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [quizChoices, setQuizChoices] = useState<LiveQuizChoices | null>(null);
  const [launchModal, setLaunchModal] = useState(false);
  const [selectedQuizLesson, setSelectedQuizLesson] = useState('');
  const [quizSec, setQuizSec] = useState('120');
  const [quizResults, setQuizResults] = useState<LiveQuizResults | null>(null);
  /** Learner: the quiz open in place of the Q&A (desktop EmbeddedQuiz), never a separate screen. */
  const [quizLaunchId, setQuizLaunchId] = useState<string | null>(null);

  const versionRef = useRef<number | null>(null);
  const inMeetingRef = useRef(false);
  const joiningRef = useRef(false);
  const attendanceActiveRef = useRef(false);
  inMeetingRef.current = inMeeting;
  attendanceActiveRef.current = inMeeting && (joinInfo?.mode === 'MOCK' || zoomStatus === 'joined');

  const loadClassroom = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [info, initialState] = await Promise.all([
        liveApi.classroom(liveClassId),
        liveApi.state(liveClassId, null, 0),
      ]);
      setClassroom(info);
      setState(initialState);
      versionRef.current = initialState.version;
      navigation.setOptions({ title: info.liveClass.title });
      if (info.role === 'HOST') {
        void instructorApi
          .liveQuizChoices(liveClassId)
          .then((c) => {
            setQuizChoices(c);
            if (c.quizzes[0]) setSelectedQuizLesson(c.quizzes[0].lessonId);
          })
          .catch(() => undefined);
      }
    } catch (err) {
      setError(liveErrorMessage(err, "You don't have access to this live class."));
    } finally {
      setLoading(false);
    }
  }, [liveClassId, navigation]);

  useEffect(() => {
    void loadClassroom();
  }, [loadClassroom]);

  useEffect(() => {
    if (!classroom) return;
    let active = true;
    const controller = new AbortController();

    const loop = async () => {
      while (active) {
        try {
          const next = await liveApi.state(
            liveClassId,
            versionRef.current,
            LIVE_POLL_WAIT_MS,
            controller.signal,
          );
          if (!active) break;
          versionRef.current = next.version;
          setState(next);
          setConnected(true);
          if (next.status === 'ENDED' && inMeetingRef.current) {
            setInMeeting(false);
            setZoomStatus('idle');
          }
        } catch {
          if (!active) break;
          setConnected(false);
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    };

    void loop();
    return () => {
      active = false;
      controller.abort();
    };
  }, [classroom, liveClassId]);

  const attendanceActive = inMeeting && (joinInfo?.mode === 'MOCK' || zoomStatus === 'joined');

  useEffect(() => {
    if (!attendanceActive) return;
    void liveApi.heartbeat(liveClassId, true).catch(() => {});
    const timer = setInterval(() => {
      void liveApi.heartbeat(liveClassId, true).catch(() => {});
    }, LIVE_ATTENDANCE.heartbeatSec * 1000);
    return () => clearInterval(timer);
  }, [attendanceActive, liveClassId]);

  useEffect(() => {
    return () => {
      if (attendanceActiveRef.current) {
        void liveApi.leave(liveClassId).catch(() => {});
      }
    };
  }, [liveClassId]);

  const handleJoin = async (skipStatusCheck = false) => {
    if (joiningRef.current || inMeetingRef.current) return;
    if (!skipStatusCheck && state?.status !== 'LIVE') {
      setJoinError(
        state?.status === 'SCHEDULED'
          ? LIVE.waitingTitle
          : state?.status === 'CANCELLED'
            ? LIVE.cancelledTitle
            : LIVE.endedTitle,
      );
      return;
    }

    joiningRef.current = true;
    setJoining(true);
    setJoinError(null);
    setLeft(false);
    try {
      const info = await liveApi.join(liveClassId);
      if (info.mode === 'ZOOM') {
        const compat = checkZoomCompatibility();
        if (!compat.supported) {
          setJoinError(
            compat.message ??
              'This device or emulator architecture is not supported by the Zoom Meeting SDK.',
          );
          return;
        }
        const paramError = validateZoomJoinParams(info);
        if (paramError) {
          setJoinError(paramError);
          return;
        }
        setJoinInfo(info);
        setZoomStatus('connecting');
        setInMeeting(true);
      } else {
        setJoinInfo(info);
        setZoomStatus('joined');
        setInMeeting(true);
        await liveApi.mockEvent(liveClassId, 'joined').catch(() => {});
      }
    } catch (err) {
      setJoinError(liveErrorMessage(err, LIVE.joinFailed));
    } finally {
      joiningRef.current = false;
      setJoining(false);
    }
  };

  const handleZoomJoined = useCallback(() => {
    setZoomStatus('joined');
    setJoinError(null);
  }, []);

  const handleZoomWaiting = useCallback(() => {
    setZoomStatus('waiting');
  }, []);

  const handleZoomFailed = useCallback((reason: string) => {
    joiningRef.current = false;
    setJoining(false);
    setInMeeting(false);
    setZoomStatus('idle');
    setLeft(false);
    setJoinError(reason || LIVE.joinFailed);
  }, []);

  const handleLeave = async () => {
    const wasActive = attendanceActiveRef.current;
    const mode = joinInfo?.mode;
    joiningRef.current = false;
    setJoining(false);
    setInMeeting(false);
    setZoomStatus('idle');
    setLeft(true);
    if (!wasActive) return;
    try {
      if (mode === 'MOCK') {
        await liveApi.mockEvent(liveClassId, 'left').catch(() => {});
      }
      await liveApi.leave(liveClassId);
    } catch {
      // Best-effort leave tracking
    }
  };

  const handleAskQuestion = async () => {
    const trimmed = questionText.trim();
    if (!trimmed) return;
    setSendingQ(true);
    setError(null);
    try {
      await liveApi.askQuestion(liveClassId, trimmed);
      setQuestionText('');
    } catch (err) {
      setError(liveErrorMessage(err, 'Unable to post question.'));
    } finally {
      setSendingQ(false);
    }
  };

  const startHostClass = async () => {
    setHostBusy(true);
    setError(null);
    try {
      await instructorApi.startLiveClass(liveClassId);
      // A class on a pasted Zoom link is hosted in Zoom (Host in Zoom); others join here at once (desktop).
      if (!classroom?.liveClass.zoomLink) await handleJoin(true);
    } catch (err) {
      setError(liveErrorMessage(err, 'Something went wrong. Try again.'));
    } finally {
      setHostBusy(false);
    }
  };

  const endHostClass = async () => {
    setHostBusy(true);
    setError(null);
    try {
      await instructorApi.endLiveClass(liveClassId);
      toast.success(LIVE.toast.ended);
    } catch (err) {
      setError(liveErrorMessage(err, 'Something went wrong. Try again.'));
    } finally {
      setHostBusy(false);
    }
  };

  const confirmEnd = () => {
    Alert.alert(LIVE.endTitle, LIVE.endBody, [
      { text: LIVE.back, style: 'cancel' },
      { text: LIVE.end, style: 'destructive', onPress: () => void endHostClass() },
    ]);
  };

  /** The instructor hosts a pasted-link class in their own Zoom app (desktop: Host in Zoom). */
  const hostInZoom = (link: string) => {
    void Linking.openURL(link).catch(() => setError("Zoom couldn't be opened on this device."));
  };

  const launchLiveQuiz = async () => {
    if (!selectedQuizLesson) return;
    setHostBusy(true);
    setError(null);
    try {
      await instructorApi.launchLiveQuiz(liveClassId, {
        lessonId: selectedQuizLesson,
        durationSec: Math.max(30, Number(quizSec) || 120),
      });
      setLaunchModal(false);
    } catch (err) {
      setError(liveErrorMessage(err, 'Unable to launch live quiz.'));
    } finally {
      setHostBusy(false);
    }
  };

  const closeActiveQuiz = async () => {
    if (!state?.activeQuiz) return;
    setHostBusy(true);
    try {
      await instructorApi.closeLiveQuiz(state.activeQuiz.launchId);
    } catch (err) {
      setError(liveErrorMessage(err, 'Unable to close live quiz.'));
    } finally {
      setHostBusy(false);
    }
  };

  const answerQ = async (qId: string) => {
    const ans = (answers[qId] ?? '').trim();
    if (!ans) return;
    try {
      await instructorApi.answerLiveQuestion(qId, ans);
    } catch (err) {
      setError(liveErrorMessage(err, 'Unable to send answer.'));
    }
  };

  const toggleHideQ = async (qId: string, hidden: boolean) => {
    try {
      await instructorApi.hideLiveQuestion(qId, hidden);
    } catch (err) {
      setError(liveErrorMessage(err, 'Unable to update visibility.'));
    }
  };

  // Learner tapped Start Quiz on the card drawn over Zoom's meeting: open it here.
  useEffect(() => onMeetingQuizStart((id) => setQuizLaunchId(id)), []);

  // Over Zoom's own meeting screen the app is hidden, so the "Quiz started" card is drawn natively.
  const isLearner = classroom?.role !== 'HOST';
  const pendingQuiz =
    isLearner && state?.activeQuiz && !state.activeQuiz.submitted && quizLaunchId !== state.activeQuiz.launchId
      ? state.activeQuiz
      : null;
  const overZoom = inMeeting && joinInfo?.mode === 'ZOOM';
  // Learner in Zoom's meeting screen: the "Class Activities" button and split Q&A / Quiz panel
  // (native, inside the meeting screen) replace the "Quiz started" card. Older builds keep the card.
  const panelMode = classActivitiesAvailable && isLearner && overZoom;
  const panelActive = panelMode && !!classroom && zoomStatus === 'joined';
  // Primitive deps only: every poll brings new objects, and the card must not flicker.
  const promptId = overZoom && !panelMode && pendingQuiz ? pendingQuiz.launchId : null;
  const promptTitle = pendingQuiz?.title ?? '';
  const promptCount = pendingQuiz?.questionCount ?? 0;
  const promptClosesAt = pendingQuiz?.closesAt ?? '';
  const serverOffset = useRef(0);
  if (state?.serverNow) serverOffset.current = new Date(state.serverNow).getTime() - Date.now();
  useEffect(() => {
    if (!promptId) {
      hideMeetingQuizPrompt();
      return;
    }
    const tick = () => {
      const left = Math.ceil((new Date(promptClosesAt).getTime() - (Date.now() + serverOffset.current)) / 1000);
      if (left <= 0) {
        hideMeetingQuizPrompt();
        return;
      }
      showMeetingQuizPrompt(
        promptId,
        promptTitle,
        `${promptCount} ${promptCount === 1 ? 'question' : 'questions'} · ${formatClock(left)} left`,
      );
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => {
      clearInterval(timer);
      hideMeetingQuizPrompt();
    };
  }, [promptId, promptTitle, promptCount, promptClosesAt]);

  // ---- Class Activities (learner, Zoom) -------------------------------------------------------
  const activities = useClassActivities();
  const seenQaRef = useRef<string | null>(null);
  const seenQuizRef = useRef<string | null>(null);

  useEffect(() => {
    resetClassActivities(liveClassId);
  }, [liveClassId]);

  // The panel's data: the live state this screen polls.
  useEffect(() => {
    if (!classroom || classroom.role === 'HOST') return;
    updateClassActivities({ classTitle: classroom.liveClass.title, watermark: classroom.watermark, state });
  }, [classroom, state]);

  useEffect(() => {
    if (!panelActive) return;
    setClassActivities(true, palette.dark);
  }, [panelActive, palette.dark]);

  useEffect(() => {
    if (!panelActive) return;
    return () => {
      setClassActivities(false, false);
      updateClassActivities({ open: false });
    };
  }, [panelActive]);

  const qaSignature = computeQaSignature(state?.questions ?? []);
  const activeQuizId = state?.activeQuiz && !state.activeQuiz.submitted ? state.activeQuiz.launchId : null;
  const qaSignatureRef = useRef(qaSignature);
  qaSignatureRef.current = qaSignature;
  const activeQuizIdRef = useRef(activeQuizId);
  activeQuizIdRef.current = activeQuizId;

  useEffect(() => {
    if (!panelActive) {
      seenQaRef.current = null;
      return;
    }
    const next = classActivitiesBadge({
      open: activities.open,
      tab: activities.tab,
      qaSignature,
      activeQuizId,
      seenQa: seenQaRef.current,
      seenQuiz: seenQuizRef.current,
    });
    seenQaRef.current = next.seenQa;
    seenQuizRef.current = next.seenQuiz;
    setClassActivitiesBadge(next.badge);
  }, [panelActive, qaSignature, activeQuizId, activities.open, activities.tab]);

  // Opened from the button (or collapsed): open on what is new, a quiz first.
  useEffect(
    () =>
      onClassActivitiesToggle((open) => {
        if (!open) {
          updateClassActivities({ open: false });
          return;
        }
        const quizId = activeQuizIdRef.current;
        const current = getClassActivities();
        let tab = current.tab;
        if (quizId && quizId !== seenQuizRef.current && current.quizLaunchId !== quizId) tab = 'quiz';
        else if (seenQaRef.current !== null && qaSignatureRef.current !== seenQaRef.current) tab = 'qa';
        updateClassActivities({ open: true, tab });
      }),
    [],
  );

  // ---- Learner alerts: the instructor asked a question or launched a quiz ----------------------
  const alertsBaselined = useRef(false);
  useEffect(() => {
    if (!classroom || !state || classroom.role === 'HOST') return;
    // What was already there when the learner opened the classroom isn't news.
    const first = !alertsBaselined.current;
    alertsBaselined.current = true;
    const announce = (event: 'QUIZ_LAUNCHED' | 'QUESTION_ASKED', refId: string, text: string) => {
      if (first) markLiveAlertSeen(event, refId);
      else void showLiveAlert({ event, refId, liveClassId, classTitle: classroom.liveClass.title, text });
    };
    for (const q of state.questions) {
      if (q.fromHost && !q.mine) announce('QUESTION_ASKED', q.id, q.text);
    }
    if (state.activeQuiz && !state.activeQuiz.submitted) {
      announce('QUIZ_LAUNCHED', state.activeQuiz.launchId, state.activeQuiz.title);
    }
  }, [classroom, state, liveClassId]);

  // Tapped an alert for this class: back to the meeting's panel, or the quiz on this screen.
  useEffect(
    () =>
      setClassroomTapHandler((alert) => {
        if (alert.liveClassId !== liveClassId || !navigation.isFocused()) return false;
        const quizRunning = alert.event === 'QUIZ_LAUNCHED' && activeQuizIdRef.current === alert.refId;
        if (panelActive) {
          returnToMeeting();
          setClassActivitiesOpen(true);
          updateClassActivities({ open: true, tab: quizRunning ? 'quiz' : 'qa' });
        } else if (quizRunning) {
          setQuizLaunchId(alert.refId);
        }
        return true;
      }),
    [liveClassId, navigation, panelActive],
  );

  const closeQuiz = useCallback(() => {
    setQuizLaunchId(null);
    // Back from the quiz: bring Zoom's meeting screen back if the learner is in one.
    if (inMeetingRef.current) returnToMeeting();
  }, []);

  if (loading) {
    return <LoadingView label="Entering live classroom..." />;
  }

  if (!classroom || !state) {
    return (
      <Screen>
        <Banner message={error ?? 'Live classroom unavailable.'} tone="destructive" />
        <AppButton title="Retry" onPress={() => void loadClassroom()} />
      </Screen>
    );
  }

  const isHost = classroom.role === 'HOST';
  const cls = classroom.liveClass;

  return (
    <Screen>
      <View style={{ gap: 6 }}>
        <View style={styles.pills}>
          <LiveStatusBadge status={state.status} />
          {cls.format === 'WEBINAR' ? <LivePill label="Webinar" /> : null}
          {cls.provider === 'MOCK' ? <LivePill label={LIVE.mockBadge} tone="amber" /> : null}
          {!connected ? (
            <View style={styles.iconTitle} accessibilityRole="alert">
              <WifiOff size={14} color={palette.rating} />
              <Text style={{ color: palette.rating, fontSize: 12, fontFamily: 'Inter_500Medium' }}>{LIVE.reconnecting}</Text>
            </View>
          ) : null}
        </View>
        <Text style={[styles.classTitle, { color: palette.foreground }]} accessibilityRole="header">
          {cls.title}
        </Text>
        <Text style={[styles.meta, { color: palette.mutedForeground }]}>
          {cls.courseTitle}
          {cls.hostName ? ` · With ${cls.hostName}` : ''}
        </Text>
      </View>

      {error ? <Banner message={error} tone="destructive" /> : null}

      {/* Learners watch only where screenshots and recording are blocked (desktop, Android). */}
      {classroom.canJoinHere === false ? (
        <Card tone="wash">
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>{LIVE.appRequiredTitle}</Text>
          <Text style={[styles.meta, { color: palette.mutedForeground }]}>{LIVE.appRequiredBody}</Text>
        </Card>
      ) : (
      <ZoomMeetingStage
        cls={cls}
        isHost={isHost}
        joinInfo={joinInfo}
        inMeeting={inMeeting}
        joining={joining}
        zoomStatus={zoomStatus}
        left={left}
        joinError={joinError}
        classStatus={state.status}
        watermark={classroom.watermark}
        onJoin={() => void handleJoin()}
        onLeave={() => void handleLeave()}
        onManageRegistration={() => navigation.navigate('LiveRegistration', { liveClassId, title: cls.title })}
        onZoomJoined={handleZoomJoined}
        onZoomWaiting={handleZoomWaiting}
        onZoomError={handleZoomFailed}
      />
      )}

      {isHost ? (
        <Card tone="wash">
          <View style={styles.rowBetween}>
            <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Host Controls</Text>
            <View style={styles.iconTitle}>
              <Users size={14} color={palette.primary} />
              <Text style={{ color: palette.primary, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                {state.presentCount ?? 0} present
              </Text>
            </View>
          </View>
          <View style={styles.hostActions}>
            {cls.zoomLink && state.status !== 'ENDED' && state.status !== 'CANCELLED' ? (
              <View style={{ gap: 4, flexBasis: '100%' }}>
                <AppButton
                  title={LIVE.hostInZoom}
                  variant="outline"
                  icon={<ExternalLink size={14} color={palette.primary} />}
                  onPress={() => hostInZoom(cls.zoomLink!)}
                />
                <Text style={[styles.meta, { color: palette.mutedForeground }]}>{LIVE.hostInZoomHint}</Text>
              </View>
            ) : null}
            {state.status === 'SCHEDULED' ? (
              <AppButton
                title={LIVE.start}
                icon={<Play size={14} color={palette.primaryForeground} />}
                loading={hostBusy}
                onPress={() => void startHostClass()}
                style={{ flex: 1 }}
              />
            ) : null}
            {state.status === 'LIVE' ? (
              <AppButton
                title={LIVE.end}
                variant="destructive"
                icon={<Square size={14} color={palette.destructiveForeground} />}
                loading={hostBusy}
                onPress={confirmEnd}
              />
            ) : null}
            {quizChoices && quizChoices.quizzes.length > 0 && state.status === 'LIVE' ? (
              <AppButton
                title="Launch live quiz"
                variant="plum"
                icon={<ClipboardCheck size={14} color={palette.secondaryForeground} />}
                onPress={() => setLaunchModal(true)}
                style={{ flex: 1 }}
              />
            ) : null}
          </View>
        </Card>
      ) : null}

      {!isHost && pendingQuiz ? (
        <LiveQuizPrompt
          key={pendingQuiz.launchId}
          quiz={pendingQuiz}
          serverNow={state.serverNow}
          onStart={() => setQuizLaunchId(pendingQuiz.launchId)}
        />
      ) : null}

      {state.activeQuiz && (isHost || (state.activeQuiz.submitted && quizLaunchId !== state.activeQuiz.launchId)) ? (
        <Card style={{ borderColor: palette.primary, borderWidth: 1.5 }}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.quizTitle, { color: palette.foreground }]}>
                Live Quiz: {state.activeQuiz.title}
              </Text>
              <Text style={[styles.meta, { color: palette.mutedForeground }]}>
                {state.activeQuiz.questionCount} questions · Closes{' '}
                {formatDateTime(state.activeQuiz.closesAt)}
                {isHost && state.activeQuiz.submissions !== undefined
                  ? ` · ${state.activeQuiz.submissions} submitted`
                  : ''}
              </Text>
            </View>
            <Badge
              label={state.activeQuiz.submitted ? 'Submitted' : 'Active'}
              tone={state.activeQuiz.submitted ? 'success' : 'accent'}
            />
          </View>
          {isHost ? (
            <View style={styles.hostActions}>
              <AppButton
                title="View scores"
                variant="outline"
                onPress={() =>
                  void instructorApi
                    .liveQuizResults(state.activeQuiz!.launchId)
                    .then(setQuizResults)
                    .catch((e) => setError(String(e)))
                }
                style={{ flex: 1 }}
              />
              <AppButton
                title="Close quiz"
                variant="destructive"
                loading={hostBusy}
                onPress={() => void closeActiveQuiz()}
              />
            </View>
          ) : (
            <AppButton
              title="View Submission"
              icon={<ClipboardCheck size={16} color={palette.primaryForeground} />}
              onPress={() => setQuizLaunchId(state.activeQuiz!.launchId)}
            />
          )}
        </Card>
      ) : null}

      {!isHost && quizLaunchId ? (
        <Card>
          <LiveQuizPanel key={quizLaunchId} launchId={quizLaunchId} onClose={closeQuiz} />
        </Card>
      ) : (
      <Card>
        <View style={styles.rowBetween}>
          <View style={styles.iconTitle}>
            <MessageSquare size={18} color={palette.primary} />
            <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
              Classroom Q&A ({state.questions.length})
            </Text>
          </View>
          <Badge label={classroom.liveClass.provider} tone="neutral" />
        </View>

        <AppInput
          label={isHost ? 'Post an announcement or prompt' : 'Ask the faculty a question'}
          value={questionText}
          onChangeText={setQuestionText}
          placeholder="Type your clinical question..."
          multiline
        />
        <AppButton
          title="Send Question"
          loading={sendingQ}
          disabled={!questionText.trim()}
          icon={<Send size={16} color={palette.primaryForeground} />}
          onPress={() => void handleAskQuestion()}
        />

        <View style={{ gap: spacing.sm, marginTop: spacing.xs }}>
          {state.questions.length === 0 ? (
            <Text style={[styles.meta, { color: palette.mutedForeground }]}>
              No questions posted yet.
            </Text>
          ) : (
            state.questions.map((q) => (
              <View
                key={q.id}
                style={[
                  styles.qCard,
                  {
                    borderColor: palette.border,
                    backgroundColor: palette.muted,
                    opacity: q.hidden ? 0.6 : 1,
                  },
                ]}
              >
                <View style={styles.rowBetween}>
                  <Text style={[styles.qAuthor, { color: palette.primary }]}>
                    {q.askedBy}
                    {q.mine ? ' (You)' : ''}
                    {q.hidden ? ' · HIDDEN' : ''}
                  </Text>
                  <Text style={[styles.meta, { color: palette.mutedForeground }]}>
                    {formatDateTime(q.createdAt)}
                  </Text>
                </View>
                <LiveMessageText
                  question={q}
                  canEdit={state.status !== 'ENDED' && state.status !== 'CANCELLED'}
                />
                {q.answer ? (
                  <View
                    style={[
                      styles.answerBox,
                      { backgroundColor: palette.dark ? '#1f3616' : '#e9f6e2' },
                    ]}
                  >
                    <Text style={[styles.qAuthor, { color: palette.success }]}>
                      Answer by {q.answeredBy ?? 'Instructor'}
                    </Text>
                    <Text style={[styles.qText, { color: palette.foreground }]}>{q.answer}</Text>
                  </View>
                ) : null}

                {isHost ? (
                  <View style={{ gap: 6, marginTop: 4 }}>
                    <AppInput
                      label=""
                      value={answers[q.id] ?? q.answer ?? ''}
                      onChangeText={(txt) => setAnswers((prev) => ({ ...prev, [q.id]: txt }))}
                      placeholder="Write faculty answer…"
                      autoCapitalize="sentences"
                    />
                    <View style={styles.hostActions}>
                      <AppButton
                        title={q.answer ? 'Update answer' : 'Answer'}
                        variant="secondary"
                        onPress={() => void answerQ(q.id)}
                        style={{ flex: 1 }}
                      />
                      <AppButton
                        title={q.hidden ? 'Show' : 'Hide'}
                        variant="outline"
                        icon={
                          q.hidden ? (
                            <Eye size={14} color={palette.primary} />
                          ) : (
                            <EyeOff size={14} color={palette.primary} />
                          )
                        }
                        onPress={() => void toggleHideQ(q.id, !q.hidden)}
                      />
                    </View>
                  </View>
                ) : null}
              </View>
            ))
          )}
        </View>
      </Card>
      )}

      <Modal visible={launchModal} animationType="slide" onRequestClose={() => setLaunchModal(false)}>
        <View style={[styles.modalRoot, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
          <AppBackdrop />
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>Launch live quiz</Text>
            <TouchableOpacity onPress={() => setLaunchModal(false)} style={{ padding: 8 }}>
              <X size={20} color={palette.foreground} />
            </TouchableOpacity>
          </View>
          <AppScrollView contentContainerStyle={styles.modalBody}>
            <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>Select quiz</Text>
            {quizChoices?.quizzes.map((qz) => {
              const active = selectedQuizLesson === qz.lessonId;
              return (
                <TouchableOpacity key={qz.lessonId} onPress={() => setSelectedQuizLesson(qz.lessonId)}>
                  <Card tone={active ? 'wash' : 'default'}>
                    <Text style={{ color: palette.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 14 }}>{qz.title}</Text>
                    <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                      {qz.chapterTitle} · {qz.questionCount} questions
                    </Text>
                  </Card>
                </TouchableOpacity>
              );
            })}
            <AppInput label="Duration (seconds)" value={quizSec} onChangeText={setQuizSec} keyboardType="number-pad" />
            <AppButton title="Launch now" loading={hostBusy} onPress={() => void launchLiveQuiz()} />
          </AppScrollView>
        </View>
      </Modal>

      <Modal visible={quizResults !== null} animationType="slide" onRequestClose={() => setQuizResults(null)}>
        {quizResults ? (
          <View style={[styles.modalRoot, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
            <AppBackdrop />
            <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
              <Text style={[styles.modalTitle, { color: palette.foreground }]}>{quizResults.title}</Text>
              <TouchableOpacity onPress={() => setQuizResults(null)} style={{ padding: 8 }}>
                <X size={20} color={palette.foreground} />
              </TouchableOpacity>
            </View>
            <AppScrollView contentContainerStyle={styles.modalBody}>
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
                {quizResults.rows.length} submissions · Avg: {quizResults.averageScore ?? '—'}%
              </Text>
              {quizResults.rows.map((r) => (
                <Card key={r.userId}>
                  <View style={styles.rowBetween}>
                    <Text style={{ color: palette.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 14 }}>{r.displayName}</Text>
                    <Badge label={`${r.scorePercent}%`} tone={r.passed ? 'success' : 'destructive'} />
                  </View>
                </Card>
              ))}
            </AppScrollView>
          </View>
        ) : null}
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  pills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  classTitle: { fontSize: 20, lineHeight: 26, fontFamily: 'Inter_700Bold' },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  iconTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  hostActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
  quizTitle: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
  meta: {
    fontFamily: 'Inter_400Regular', fontSize: 12,
  },
  qCard: {
    padding: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    gap: 6,
  },
  qAuthor: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
  },
  qText: {
    fontFamily: 'Inter_400Regular', fontSize: 14,
    lineHeight: 20,
  },
  answerBox: {
    padding: spacing.sm,
    borderRadius: 8,
    gap: 4,
    marginTop: 4,
  },
  modalRoot: { flex: 1 },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: { fontSize: 18, fontFamily: 'Inter_700Bold' },
  modalBody: { padding: 16, gap: 14, paddingBottom: 40 },
});
