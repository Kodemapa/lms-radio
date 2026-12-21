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
  Eye,
  EyeOff,
  MessageSquare,
  Play,
  Send,
  Square,
  Users,
  X,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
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
import { formatDateTime } from '../../utils/format';
import { ZoomMeetingStage } from './ZoomMeetingStage';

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

  const versionRef = useRef<number | null>(null);
  const inMeetingRef = useRef(false);
  inMeetingRef.current = inMeeting;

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
      setError(err instanceof Error ? err.message : 'Unable to open live classroom.');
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
          if (next.status === 'ENDED' && inMeetingRef.current) {
            setInMeeting(false);
          }
        } catch {
          if (!active) break;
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

  useEffect(() => {
    if (!inMeeting) return;
    void liveApi.heartbeat(liveClassId, true).catch(() => {});
    const timer = setInterval(() => {
      void liveApi.heartbeat(liveClassId, true).catch(() => {});
    }, LIVE_ATTENDANCE.heartbeatSec * 1000);
    return () => clearInterval(timer);
  }, [inMeeting, liveClassId]);

  useEffect(() => {
    return () => {
      if (inMeetingRef.current) {
        void liveApi.leave(liveClassId).catch(() => {});
      }
    };
  }, [liveClassId]);

  const handleJoin = async () => {
    setJoining(true);
    setError(null);
    try {
      const info = await liveApi.join(liveClassId);
      setJoinInfo(info);
      setInMeeting(true);
      if (info.mode === 'MOCK') {
        await liveApi.mockEvent(liveClassId, 'joined').catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join meeting.');
    } finally {
      setJoining(false);
    }
  };

  const handleLeave = async () => {
    setInMeeting(false);
    try {
      if (joinInfo?.mode === 'MOCK') {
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
      setError(err instanceof Error ? err.message : 'Unable to post question.');
    } finally {
      setSendingQ(false);
    }
  };

  const startHostClass = async () => {
    setHostBusy(true);
    setError(null);
    try {
      await instructorApi.startLiveClass(liveClassId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start class.');
    } finally {
      setHostBusy(false);
    }
  };

  const endHostClass = async () => {
    setHostBusy(true);
    setError(null);
    try {
      await instructorApi.endLiveClass(liveClassId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to end class.');
    } finally {
      setHostBusy(false);
    }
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
      setError(err instanceof Error ? err.message : 'Unable to launch live quiz.');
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
      setError(err instanceof Error ? err.message : 'Unable to close live quiz.');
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
      setError(err instanceof Error ? err.message : 'Unable to send answer.');
    }
  };

  const toggleHideQ = async (qId: string, hidden: boolean) => {
    try {
      await instructorApi.hideLiveQuestion(qId, hidden);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update visibility.');
    }
  };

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

  return (
    <Screen>
      {error ? <Banner message={error} tone="destructive" /> : null}

      {/* Learners watch only where screenshots and recording are blocked (desktop, Android). */}
      {classroom.canJoinHere === false ? (
        <Card tone="wash">
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Join from the desktop or Android app</Text>
          <Text style={[styles.meta, { color: palette.mutedForeground }]}>
            To protect the class, it can be watched only in the GIFS desktop app (Windows, Mac) or the GIFS Android app, where
            screenshots and screen recording are blocked. You can still post questions here.
          </Text>
        </Card>
      ) : (
      <ZoomMeetingStage
        joinInfo={joinInfo}
        inMeeting={inMeeting}
        joining={joining}
        classStatus={state.status}
        watermark={classroom.watermark}
        onJoin={() => void handleJoin()}
        onLeave={() => void handleLeave()}
        onZoomError={(reason) => setError(`Zoom couldn't open the class (${reason}). Try again.`)}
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
            {state.status === 'SCHEDULED' ? (
              <AppButton
                title="Start class now"
                icon={<Play size={14} color={palette.primaryForeground} />}
                loading={hostBusy}
                onPress={() => void startHostClass()}
                style={{ flex: 1 }}
              />
            ) : null}
            {state.status === 'LIVE' ? (
              <AppButton
                title="End class"
                variant="destructive"
                icon={<Square size={14} color={palette.destructiveForeground} />}
                loading={hostBusy}
                onPress={() => void endHostClass()}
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

      {state.activeQuiz ? (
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
              title={state.activeQuiz.submitted ? 'View Submission' : 'Open Live Quiz'}
              icon={<ClipboardCheck size={16} color={palette.primaryForeground} />}
              onPress={() =>
                navigation.navigate('LiveQuiz', {
                  launchId: state.activeQuiz!.launchId,
                  liveClassId,
                })
              }
            />
          )}
        </Card>
      ) : null}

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
                <Text style={[styles.qText, { color: palette.foreground }]}>{q.text}</Text>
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
