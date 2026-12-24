import { LIVE_LIMITS, type LiveActiveQuiz, type LiveQuestion } from '@obgyn/types';
import { ClipboardList, Clock, MessageSquare, Send } from 'lucide-react-native';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { liveApi } from '../../api/endpoints';
import { AppErrorBoundary } from '../../components/AppErrorBoundary';
import { ToastHost } from '../../components/Toast';
import { AppButton } from '../../components/ui';
import { ThemeProvider } from '../../context/ThemeContext';
import { fonts, radii, spacing, usePalette, type Palette } from '../../theme/tokens';
import { formatClock, formatDateTime } from '../../utils/format';
import { updateClassActivities, useClassActivities } from './classActivitiesStore';
import { LiveMessageText } from './LiveMessageText';
import { LiveQuizPanel } from './LiveQuizPanel';
import { liveErrorMessage } from './liveText';

/** Wording for the panel (English; same keys as the desktop classroom where they exist). */
const T = {
  qaTab: 'Q&A',
  quizTab: 'Quiz',
  qaEmpty: "No questions or announcements yet. Your instructor's questions will appear here.",
  inputPlaceholder: 'Type your answer or question…',
  inputLabel: 'Your answer or question',
  send: 'Send',
  sendFailed: "Your message couldn't be sent. Try again.",
  you: ' (You)',
  answerBy: (name: string | null) => `Answer by ${name ?? 'Instructor'}`,
  noQuiz: 'No quiz is running. When your instructor launches one, a dot appears on Class Activities.',
  quizKicker: 'Quiz started',
  quizBody: (count: number) => `${count} ${count === 1 ? 'question' : 'questions'}`,
  timeLeft: (time: string) => `Time left ${time}`,
  start: 'Start Quiz',
  startHint: 'The quiz opens here. Your class keeps playing above.',
  closed: 'This quiz has closed.',
  submitted: "You've submitted this quiz.",
  viewSubmission: 'View submission',
};

/**
 * React root rendered inside Zoom's meeting screen by the native split panel
 * (modules/live-watermark ClassActivities.kt), registered in index.ts. It has its own providers
 * (it is not under App); its data comes from the classroom screen through classActivitiesStore.
 */
export function ClassActivitiesSurface() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppErrorBoundary>
          <ClassActivitiesBody />
        </AppErrorBoundary>
        <ToastHost />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function ClassActivitiesBody() {
  const palette = usePalette();
  const snap = useClassActivities();
  const questions = snap.state?.questions ?? [];
  const quiz = snap.state?.activeQuiz ?? null;
  const quizWaiting = !!quiz && !quiz.submitted && snap.quizLaunchId !== quiz.launchId;

  return (
    <View style={[styles.root, { backgroundColor: palette.card }]}>
      <View style={[styles.tabs, { borderBottomColor: palette.border }]} accessibilityRole="tablist">
        <TabButton
          palette={palette}
          label={`${T.qaTab} (${questions.length})`}
          icon={<MessageSquare size={16} color={snap.tab === 'qa' ? palette.primary : palette.mutedForeground} />}
          active={snap.tab === 'qa'}
          onPress={() => updateClassActivities({ tab: 'qa' })}
        />
        <TabButton
          palette={palette}
          label={T.quizTab}
          icon={<ClipboardList size={16} color={snap.tab === 'quiz' ? palette.primary : palette.mutedForeground} />}
          active={snap.tab === 'quiz'}
          dot={quizWaiting && snap.tab !== 'quiz'}
          onPress={() => updateClassActivities({ tab: 'quiz' })}
        />
      </View>
      {/* Both tabs stay mounted: the draft, the quiz answers and the quiz timer keep going. */}
      <View style={[styles.flex, snap.tab !== 'qa' && styles.hidden]}>
        <QaTab palette={palette} liveClassId={snap.liveClassId} questions={questions} draft={snap.draft} />
      </View>
      <View style={[styles.flex, snap.tab !== 'quiz' && styles.hidden]}>
        <QuizTab
          palette={palette}
          quiz={quiz}
          serverNow={snap.state?.serverNow ?? null}
          quizLaunchId={snap.quizLaunchId}
        />
      </View>
    </View>
  );
}

function TabButton({
  palette,
  label,
  icon,
  active,
  dot,
  onPress,
}: {
  palette: Palette;
  label: string;
  icon: React.ReactNode;
  active: boolean;
  dot?: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={dot ? `${label}, new` : label}
      onPress={onPress}
      style={[styles.tab, { borderBottomColor: active ? palette.primary : 'transparent' }]}
    >
      {icon}
      <Text style={[styles.tabText, { color: active ? palette.primary : palette.mutedForeground }]}>{label}</Text>
      {dot ? <View style={[styles.tabDot, { backgroundColor: palette.accent }]} /> : null}
    </TouchableOpacity>
  );
}

function QaTab({
  palette,
  liveClassId,
  questions,
  draft,
}: {
  palette: Palette;
  liveClassId: string | null;
  questions: LiveQuestion[];
  draft: string;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const count = questions.length;

  // Something new posted: show it.
  useEffect(() => {
    scrollRef.current?.scrollToEnd({ animated: true });
  }, [count]);

  const send = async () => {
    const text = draft.trim();
    if (!text || !liveClassId || sending) return;
    setSending(true);
    setError(null);
    try {
      await liveApi.askQuestion(liveClassId, text);
      updateClassActivities({ draft: '' });
    } catch (err) {
      setError(liveErrorMessage(err, T.sendFailed));
    } finally {
      setSending(false);
    }
  };

  const canSend = !!draft.trim() && !sending;

  return (
    <View style={styles.flex}>
      <ScrollView
        ref={scrollRef}
        style={styles.flex}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
      >
        {count === 0 ? (
          <Text style={[styles.meta, { color: palette.mutedForeground }]}>{T.qaEmpty}</Text>
        ) : (
          questions.map((q) => (
            <View key={q.id} style={[styles.qCard, { borderColor: palette.border, backgroundColor: palette.muted }]}>
              <View style={styles.rowBetween}>
                <Text style={[styles.qAuthor, { color: palette.primary }]} numberOfLines={1}>
                  {q.askedBy}
                  {q.mine ? T.you : ''}
                </Text>
                <Text style={[styles.small, { color: palette.mutedForeground }]}>{formatDateTime(q.createdAt)}</Text>
              </View>
              <LiveMessageText question={q} canEdit />
              {q.answer ? (
                <View style={[styles.answerBox, { backgroundColor: palette.dark ? '#1f3616' : '#e9f6e2' }]}>
                  <Text style={[styles.qAuthor, { color: palette.success }]}>{T.answerBy(q.answeredBy)}</Text>
                  <Text style={[styles.qText, { color: palette.foreground }]}>{q.answer}</Text>
                </View>
              ) : null}
            </View>
          ))
        )}
      </ScrollView>
      {error ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: palette.destructive }]}>
          {error}
        </Text>
      ) : null}
      {/* Kept below the list, so it stays in view above the keyboard (the panel moves up with it). */}
      <View style={[styles.inputRow, { borderTopColor: palette.border }]}>
        <TextInput
          value={draft}
          onChangeText={(text) => updateClassActivities({ draft: text })}
          placeholder={T.inputPlaceholder}
          placeholderTextColor={palette.mutedForeground}
          accessibilityLabel={T.inputLabel}
          multiline
          maxLength={LIVE_LIMITS.questionMax}
          style={[
            styles.input,
            { color: palette.foreground, borderColor: palette.border, backgroundColor: palette.background },
          ]}
        />
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={T.send}
          accessibilityState={{ disabled: !canSend, busy: sending }}
          disabled={!canSend}
          onPress={() => void send()}
          style={[styles.sendButton, { backgroundColor: palette.primary, opacity: canSend || sending ? 1 : 0.5 }]}
        >
          {sending ? (
            <ActivityIndicator size="small" color={palette.primaryForeground} />
          ) : (
            <Send size={18} color={palette.primaryForeground} />
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

function QuizTab({
  palette,
  quiz,
  serverNow,
  quizLaunchId,
}: {
  palette: Palette;
  quiz: LiveActiveQuiz | null;
  serverNow: string | null;
  quizLaunchId: string | null;
}) {
  let body: React.ReactNode;
  if (quizLaunchId) {
    // The paper (with its timer, auto-submit at 0:00 and draft answers) stays mounted while the
    // learner switches tabs or collapses the panel.
    body = (
      <LiveQuizPanel
        key={quizLaunchId}
        launchId={quizLaunchId}
        onClose={() => updateClassActivities({ quizLaunchId: null, tab: 'qa' })}
      />
    );
  } else if (quiz && !quiz.submitted && serverNow) {
    body = (
      <QuizReadyCard
        key={quiz.launchId}
        palette={palette}
        quiz={quiz}
        serverNow={serverNow}
        onStart={() => updateClassActivities({ quizLaunchId: quiz.launchId })}
      />
    );
  } else if (quiz?.submitted) {
    body = (
      <View style={[styles.card, { borderColor: palette.border, backgroundColor: palette.muted }]}>
        <Text style={[styles.cardTitle, { color: palette.foreground }]}>{quiz.title}</Text>
        <Text style={[styles.meta, { color: palette.mutedForeground }]}>{T.submitted}</Text>
        <AppButton
          title={T.viewSubmission}
          variant="outline"
          onPress={() => updateClassActivities({ quizLaunchId: quiz.launchId })}
        />
      </View>
    );
  } else {
    body = <Text style={[styles.meta, { color: palette.mutedForeground }]}>{T.noQuiz}</Text>;
  }
  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
      {body}
    </ScrollView>
  );
}

function QuizReadyCard({
  palette,
  quiz,
  serverNow,
  onStart,
}: {
  palette: Palette;
  quiz: LiveActiveQuiz;
  serverNow: string;
  onStart: () => void;
}) {
  const offset = useRef(new Date(serverNow).getTime() - Date.now());
  const compute = () => Math.ceil((new Date(quiz.closesAt).getTime() - (Date.now() + offset.current)) / 1000);
  const [left, setLeft] = useState(compute);
  useEffect(() => {
    const timer = setInterval(() => setLeft(compute()), 1000);
    return () => clearInterval(timer);
  }, [quiz.closesAt]);

  if (left <= 0) {
    return <Text style={[styles.meta, { color: palette.mutedForeground }]}>{T.closed}</Text>;
  }
  const urgent = left < 30;
  const timerColor = urgent ? (palette.dark ? '#fecaca' : '#991b1b') : palette.primary;
  return (
    <View
      accessibilityRole="alert"
      style={[styles.card, { borderColor: palette.primary, backgroundColor: palette.card }]}
    >
      <View style={styles.rowBetween}>
        <Text style={[styles.kicker, { color: palette.accentDeep }]}>{T.quizKicker.toUpperCase()}</Text>
        <View
          accessibilityRole="timer"
          accessibilityLabel={T.timeLeft(formatClock(left))}
          style={[
            styles.timer,
            { backgroundColor: urgent ? (palette.dark ? 'rgba(127,29,29,0.4)' : '#fee2e2') : palette.primaryLight },
          ]}
        >
          <Clock size={14} color={timerColor} />
          <Text style={[styles.timerText, { color: timerColor }]}>{formatClock(left)}</Text>
        </View>
      </View>
      <Text style={[styles.cardTitle, { color: palette.foreground }]}>{quiz.title}</Text>
      <Text style={[styles.meta, { color: palette.mutedForeground }]}>{T.quizBody(quiz.questionCount)}</Text>
      <AppButton title={T.start} onPress={onStart} />
      <Text style={[styles.small, { color: palette.mutedForeground }]}>{T.startHint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  hidden: { display: 'none' },
  tabs: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: spacing.sm },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    minHeight: 44,
    borderBottomWidth: 2,
  },
  tabText: { fontFamily: fonts.semibold, fontSize: 14 },
  tabDot: { width: 8, height: 8, borderRadius: 4 },
  list: { padding: spacing.md, gap: spacing.sm },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  qCard: { padding: spacing.sm, borderRadius: radii.md, borderWidth: 1, gap: 6 },
  qAuthor: { fontFamily: fonts.semibold, fontSize: 12, flexShrink: 1 },
  qText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  answerBox: { padding: spacing.sm, borderRadius: 8, gap: 4, marginTop: 4 },
  meta: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
  small: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 },
  error: { fontFamily: fonts.regular, fontSize: 12, paddingHorizontal: spacing.md, paddingTop: 4 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 110,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  sendButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  card: { borderWidth: 1.5, borderRadius: radii.lg, padding: spacing.md, gap: spacing.sm },
  cardTitle: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 23 },
  kicker: { fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 0.6 },
  timer: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  timerText: { fontFamily: fonts.semibold, fontSize: 14, fontVariant: ['tabular-nums'] },
});
