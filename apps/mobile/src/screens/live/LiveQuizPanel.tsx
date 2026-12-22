import { type LiveActiveQuiz, type LiveQuizPaper } from '@obgyn/types';
import { CheckCircle2, ClipboardList, Clock, Undo2, XCircle } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { liveApi } from '../../api/endpoints';
import { CubeLoader } from '../../components/GlobalLoader';
import { ProtectedSurface } from '../../components/ProtectedSurface';
import { toast } from '../../components/Toast';
import { AppButton } from '../../components/ui';
import { fonts, radii, spacing, typography, usePalette } from '../../theme/tokens';
import { formatClock } from '../../utils/format';
import { liveErrorMessage } from './liveText';

/** Desktop wording (messages/en.json → Live.quizPrompt, Live.quizTab, Exam). */
const T = {
  promptKicker: 'Quiz started',
  later: 'Later',
  start: 'Start Quiz',
  besideHint: 'Opens here, in place of the Q&A. The class keeps playing.',
  pill: (time: string) => `Quiz running · ${time} · Open`,
  body: (count: number, time: string) => `${count} ${count === 1 ? 'question' : 'questions'} · ${time} left`,
  kicker: (title: string) => `Live quiz · ${title}`,
  passMark: (p: number) => `Pass mark ${p}%`,
  backToClass: 'Back to Q&A',
  loadFailed: "The quiz couldn't be loaded. Try again.",
  submit: 'Submit quiz',
  submitting: 'Submitting…',
  submitFailed: "Your answers couldn't be submitted. Try again.",
  score: (s: number) => `You scored ${s}%`,
  reviewLater: 'The answers will be shown here when the quiz closes for everyone.',
  reviewBelow: 'Review the answers below.',
  closed: 'This quiz has closed.',
  correct: 'Correct answer',
  yourChoice: 'Your choice',
  confirmTitle: 'Submit your quiz?',
  confirmUnanswered: (n: number) =>
    `${n} ${n === 1 ? 'question is' : 'questions are'} unanswered. You can't change your answers after submitting.`,
  confirmBody: "You can't change your answers after submitting.",
  cancel: 'Cancel',
  submittedToast: (s: number) => `Quiz submitted: you scored ${s}%.`,
  returning: 'Taking you back to Q&A…',
};

/** Answers survive the panel closing ("Back to Q&A", "Later") until the quiz is submitted. */
const draftAnswers = new Map<string, Record<string, string[]>>();
/** After a submit, the learner is taken back to the Q&A after this delay. */
const RETURN_TO_QA_MS = 4000;

/** Seconds left from the server's clock (corrects a phone clock that is off). */
function useSecondsLeft(closesAt: string, serverNow: string): number {
  const offset = useRef(new Date(serverNow).getTime() - Date.now());
  const compute = useCallback(() => (new Date(closesAt).getTime() - (Date.now() + offset.current)) / 1000, [closesAt]);
  const [left, setLeft] = useState(compute);
  useEffect(() => {
    setLeft(compute());
    const timer = setInterval(() => setLeft(compute()), 1000);
    return () => clearInterval(timer);
  }, [compute]);
  return left;
}

/**
 * Learner: a quiz was launched in the class. Start Quiz opens it in the classroom, in place of
 * the Q&A (desktop: the side panel beside the meeting). "Later" shrinks it to a pill.
 */
export function LiveQuizPrompt({ quiz, serverNow, onStart }: { quiz: LiveActiveQuiz; serverNow: string; onStart: () => void }) {
  const palette = usePalette();
  const [minimised, setMinimised] = useState(false);
  const left = useSecondsLeft(quiz.closesAt, serverNow);
  if (left <= 0) return null;

  if (minimised) {
    return (
      <TouchableOpacity
        accessibilityRole="button"
        onPress={() => setMinimised(false)}
        style={[styles.pill, { backgroundColor: palette.primary }]}
      >
        <ClipboardList size={16} color={palette.primaryForeground} />
        <Text style={[styles.pillText, { color: palette.primaryForeground }]}>{T.pill(formatClock(Math.ceil(left)))}</Text>
      </TouchableOpacity>
    );
  }
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={[styles.prompt, { backgroundColor: palette.card, borderColor: palette.primary }]}
    >
      <View style={styles.rowBetween}>
        <Text style={[styles.kicker, { color: palette.accentDeep }]}>{T.promptKicker.toUpperCase()}</Text>
        <TouchableOpacity accessibilityRole="button" onPress={() => setMinimised(true)} hitSlop={8} style={styles.later}>
          <Text style={[styles.laterText, { color: palette.mutedForeground }]}>{T.later}</Text>
        </TouchableOpacity>
      </View>
      <Text style={[styles.promptTitle, { color: palette.foreground }]}>{quiz.title}</Text>
      <Text style={[styles.meta, { color: palette.mutedForeground }]}>{T.body(quiz.questionCount, formatClock(Math.ceil(left)))}</Text>
      <AppButton title={T.start} onPress={onStart} />
      <Text style={[styles.small, { color: palette.mutedForeground }]}>{T.besideHint}</Text>
    </View>
  );
}

/** The quiz paper, loaded and shown in the classroom in place of the Q&A (desktop EmbeddedQuiz). */
export function LiveQuizPanel({ launchId, onClose }: { launchId: string; onClose: () => void }) {
  const palette = usePalette();
  const [paper, setPaper] = useState<LiveQuizPaper | null | undefined>(undefined);

  const load = useCallback(async () => {
    setPaper(undefined);
    setPaper(await liveApi.quizPaper(launchId).catch(() => null));
  }, [launchId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (paper === undefined) {
    return (
      <View style={styles.center} accessibilityRole="progressbar">
        <CubeLoader size={64} />
      </View>
    );
  }
  if (paper === null) {
    return (
      <View style={styles.center}>
        <Text accessibilityRole="alert" style={[styles.meta, { color: palette.foreground, textAlign: 'center' }]}>
          {T.loadFailed}
        </Text>
        <AppButton title="Try again" variant="outline" onPress={() => void load()} />
        <AppButton title={T.backToClass} variant="ghost" onPress={onClose} />
      </View>
    );
  }
  return <QuizPaperView initial={paper} onClose={onClose} />;
}

function QuizPaperView({ initial, onClose }: { initial: LiveQuizPaper; onClose: () => void }) {
  const palette = usePalette();
  const [paper, setPaper] = useState(initial);
  const [answers, setAnswers] = useState<Record<string, string[]>>(() => draftAnswers.get(initial.launchId) ?? {});
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const [returning, setReturning] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!initial.result) draftAnswers.set(initial.launchId, answers);
  }, [answers, initial.launchId, initial.result]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitted = useRef(!!initial.result);
  const left = useSecondsLeft(paper.closesAt, paper.serverNow);
  const result = paper.result;

  const submit = useCallback(async () => {
    if (submitted.current) return;
    submitted.current = true;
    setPending(true);
    setError(null);
    try {
      const res = await liveApi.submitQuiz(paper.launchId, answersRef.current);
      draftAnswers.delete(paper.launchId);
      toast.success(T.submittedToast(res.scorePercent));
      const fresh = await liveApi.quizPaper(paper.launchId).catch(() => null);
      if (fresh) setPaper(fresh);
      // Desktop: after finishing, the side panel goes back to the Q&A.
      setReturning(true);
    } catch (err) {
      submitted.current = false;
      setError(liveErrorMessage(err, T.submitFailed));
      // Already submitted (e.g. on another device): show what was saved.
      const fresh = await liveApi.quizPaper(paper.launchId).catch(() => null);
      if (fresh?.result) {
        submitted.current = true;
        setPaper(fresh);
      }
    } finally {
      setPending(false);
    }
  }, [paper.launchId]);

  useEffect(() => {
    if (!returning) return;
    const timer = setTimeout(() => onCloseRef.current(), RETURN_TO_QA_MS);
    return () => clearTimeout(timer);
  }, [returning]);

  // Timer: submit whatever is answered at 0:00 (as on desktop).
  useEffect(() => {
    if (!paper.result && !paper.closed && left <= 0) void submit();
  }, [left, paper.result, paper.closed, submit]);

  const toggle = (questionId: string, optionId: string, multiple: boolean) =>
    setAnswers((current) => {
      const selected = current[questionId] ?? [];
      const next = multiple ? (selected.includes(optionId) ? selected.filter((id) => id !== optionId) : [...selected, optionId]) : [optionId];
      return { ...current, [questionId]: next };
    });
  const unanswered = paper.questions.filter((q) => !answers[q.id]?.length).length;

  const confirmSubmit = () => {
    Alert.alert(T.confirmTitle, unanswered > 0 ? T.confirmUnanswered(unanswered) : T.confirmBody, [
      { text: T.cancel, style: 'cancel' },
      { text: T.submit, onPress: () => void submit() },
    ]);
  };

  const muted = { color: palette.mutedForeground };

  return (
    <View style={{ gap: spacing.md }}>
      <View style={styles.rowBetween}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.kicker, { color: palette.accentDeep }]} numberOfLines={2}>
            {T.kicker(paper.liveClassTitle).toUpperCase()}
          </Text>
          <Text style={[styles.quizTitle, { color: palette.foreground }]} accessibilityRole="header">
            {paper.title}
          </Text>
          <Text style={[styles.meta, muted]}>{T.passMark(paper.passPercent)}</Text>
        </View>
        {!result && !paper.closed ? (
          <View
            accessibilityRole="timer"
            accessibilityLabel={`Time left ${formatClock(Math.max(0, Math.ceil(left)))}`}
            style={[
              styles.timer,
              { backgroundColor: left < 30 ? (palette.dark ? 'rgba(127,29,29,0.4)' : '#fee2e2') : palette.primaryLight },
            ]}
          >
            <Clock size={18} color={left < 30 ? (palette.dark ? '#fecaca' : '#991b1b') : palette.primary} />
            <Text style={[styles.timerText, { color: left < 30 ? (palette.dark ? '#fecaca' : '#991b1b') : palette.primary }]}>
              {formatClock(Math.max(0, Math.ceil(left)))}
            </Text>
          </View>
        ) : null}
      </View>

      {result ? (
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.resultBox,
            { backgroundColor: result.passed ? (palette.dark ? 'rgba(20,83,45,0.3)' : '#f0fdf4') : palette.dark ? 'rgba(120,53,15,0.3)' : '#fffbeb' },
          ]}
        >
          <View style={styles.row}>
            {result.passed ? <CheckCircle2 size={22} color={palette.success} /> : <XCircle size={22} color={palette.rating} />}
            <Text style={[styles.scoreText, { color: palette.foreground }]}>{T.score(result.scorePercent)}</Text>
          </View>
          <Text style={[styles.meta, { color: palette.foreground }]}>{paper.closed ? T.reviewBelow : T.reviewLater}</Text>
          {returning ? <Text style={[styles.small, muted]}>{T.returning}</Text> : null}
        </View>
      ) : paper.closed ? (
        <View style={[styles.resultBox, { backgroundColor: palette.muted }]}>
          <Text style={[styles.meta, { color: palette.foreground }]}>{T.closed}</Text>
        </View>
      ) : (
        <ProtectedSurface watermark={paper.watermark} style={{ gap: spacing.md }}>
          {paper.questions.map((q, i) => {
            const picked = answers[q.id] ?? [];
            return (
              <View key={q.id} style={[styles.question, { borderColor: palette.border, backgroundColor: palette.card }]}>
                <Text style={[styles.questionText, { color: palette.foreground }]}>
                  {i + 1}. {q.text}
                </Text>
                {q.allowMultiple ? <Text style={[styles.small, muted]}>Choose all that apply.</Text> : null}
                {q.options.map((o) => {
                  const selected = picked.includes(o.id);
                  return (
                    <TouchableOpacity
                      key={o.id}
                      disabled={pending}
                      accessibilityRole={q.allowMultiple ? 'checkbox' : 'radio'}
                      accessibilityState={{ checked: selected, disabled: pending }}
                      onPress={() => toggle(q.id, o.id, q.allowMultiple)}
                      style={[
                        styles.option,
                        { borderColor: selected ? palette.primary : palette.border, backgroundColor: selected ? palette.primaryLight : palette.muted },
                      ]}
                    >
                      <Text style={[styles.optionText, { color: palette.foreground }]}>{o.text}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            );
          })}
          {error ? (
            <Text accessibilityRole="alert" style={[styles.meta, { color: palette.destructive }]}>
              {error}
            </Text>
          ) : null}
          <AppButton title={pending ? T.submitting : T.submit} loading={pending} disabled={pending} onPress={confirmSubmit} />
        </ProtectedSurface>
      )}

      {result && paper.closed && result.questions.length
        ? paper.questions.map((q, i) => {
            const graded = result.questions.find((r) => r.questionId === q.id);
            return (
              <View key={q.id} style={[styles.question, { borderColor: palette.border, backgroundColor: palette.card }]}>
                <Text style={[styles.questionText, { color: palette.foreground }]}>
                  {i + 1}. {q.text}
                </Text>
                {q.options.map((o) => {
                  const correct = graded?.correctOptionIds.includes(o.id);
                  const pickedOpt = graded?.selectedOptionIds.includes(o.id);
                  return (
                    <View
                      key={o.id}
                      style={[styles.option, { borderColor: correct ? palette.success : pickedOpt ? palette.destructive : palette.border }]}
                    >
                      <Text style={[styles.optionText, { color: palette.foreground }]}>
                        {o.text}
                        {correct ? <Text style={{ color: palette.success, fontSize: 12 }}>{`  ${T.correct}`}</Text> : null}
                        {pickedOpt && !correct ? <Text style={{ color: palette.destructive, fontSize: 12 }}>{`  ${T.yourChoice}`}</Text> : null}
                      </Text>
                    </View>
                  );
                })}
                {graded?.explanation ? (
                  <Text style={[styles.meta, styles.explanation, { color: palette.foreground, backgroundColor: palette.muted }]}>{graded.explanation}</Text>
                ) : null}
              </View>
            );
          })
        : null}

      <View style={[styles.footer, { borderTopColor: palette.border }]}>
        <AppButton
          title={T.backToClass}
          variant={result || paper.closed ? 'primary' : 'outline'}
          icon={<Undo2 size={14} color={result || paper.closed ? palette.primaryForeground : palette.primary} />}
          onPress={onClose}
        />
        <Text style={[styles.small, muted]}>Your live class keeps running while you answer.</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
  rowBetween: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  kicker: { fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 0.6 },
  later: { minHeight: 32, justifyContent: 'center' },
  laterText: { fontFamily: fonts.medium, fontSize: 12 },
  prompt: { borderWidth: 1.5, borderRadius: 24, padding: spacing.lg, gap: spacing.sm },
  promptTitle: { ...typography.heading },
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 8, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10 },
  pillText: { fontFamily: fonts.semibold, fontSize: 13 },
  quizTitle: { fontFamily: fonts.bold, fontSize: 20, lineHeight: 26 },
  meta: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
  small: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 },
  timer: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  timerText: { fontFamily: fonts.semibold, fontSize: 17, fontVariant: ['tabular-nums'] },
  resultBox: { borderRadius: 18, padding: spacing.lg, gap: spacing.sm },
  scoreText: { fontFamily: fonts.semibold, fontSize: 18 },
  question: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.md, gap: spacing.sm },
  questionText: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21 },
  option: { borderWidth: 1.5, borderRadius: radii.md, padding: 12 },
  optionText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  explanation: { borderRadius: radii.md, padding: 8 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.md, gap: 6, alignItems: 'flex-start' },
});
