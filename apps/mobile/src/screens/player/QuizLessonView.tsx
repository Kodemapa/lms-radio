import { type QuizQuestionPublic, type QuizResult } from '@obgyn/types';
import { CheckCircle2, RotateCcw, XCircle } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { learningApi } from '../../api/endpoints';
import { AppButton, Badge, Banner, Card } from '../../components/ui';
import { fonts, radii, spacing, typography, usePalette } from '../../theme/tokens';

interface Props {
  lessonId: string;
  passPercent: number;
  questions: QuizQuestionPublic[];
  initialResult: QuizResult | null;
  enrolled: boolean;
  onCompletedChange: (completed: boolean) => void;
}

export function QuizLessonView({
  lessonId,
  passPercent,
  questions,
  initialResult,
  enrolled,
  onCompletedChange,
}: Props) {
  const palette = usePalette();
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [result, setResult] = useState<QuizResult | null>(initialResult);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const answeredCount = useMemo(
    () => questions.filter((q) => (answers[q.id]?.length ?? 0) > 0).length,
    [answers, questions],
  );

  const toggleOption = (q: QuizQuestionPublic, optionId: string) => {
    setAnswers((prev) => {
      const current = prev[q.id] ?? [];
      if (q.allowMultiple) {
        const next = current.includes(optionId)
          ? current.filter((x) => x !== optionId)
          : [...current, optionId];
        return { ...prev, [q.id]: next };
      }
      return { ...prev, [q.id]: [optionId] };
    });
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const next = await learningApi.submitQuiz(lessonId, answers);
      setResult(next);
      if (next.passed) onCompletedChange(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit quiz.');
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    return (
      <View style={{ gap: spacing.md }}>
        <Card>
          <View style={styles.resultRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.resultScore, { color: palette.foreground }]}>
                Score: {result.scorePercent}%
              </Text>
              <Text style={[styles.meta, { color: palette.mutedForeground }]}>
                Pass mark: {result.passPercent}%
              </Text>
            </View>
            <Badge
              label={result.passed ? 'Passed' : 'Needs Review'}
              tone={result.passed ? 'success' : 'accent'}
            />
          </View>
          <AppButton
            title="Retake Quiz"
            variant="secondary"
            icon={<RotateCcw size={16} color={palette.primary} />}
            onPress={() => {
              setResult(null);
              setAnswers({});
            }}
          />
        </Card>

        {result.questions.map((qr, index) => {
          const question = questions.find((q) => q.id === qr.questionId);
          return (
            <Card key={qr.questionId}>
              <View style={styles.reviewHeader}>
                {qr.correct ? (
                  <CheckCircle2 size={18} color={palette.success} />
                ) : (
                  <XCircle size={18} color={palette.destructive} />
                )}
                <Text style={[styles.questionTitle, { color: palette.foreground, flex: 1 }]}>
                  {index + 1}. {question?.text ?? 'Question'}
                </Text>
              </View>
              {question?.options.map((opt) => {
                const picked = qr.selectedOptionIds.includes(opt.id);
                const isCorrect = qr.correctOptionIds.includes(opt.id);
                const borderColor = isCorrect
                  ? palette.success
                  : picked
                    ? palette.destructive
                    : palette.border;
                return (
                  <View
                    key={opt.id}
                    style={[
                      styles.optionBox,
                      {
                        borderColor,
                        backgroundColor: isCorrect
                          ? (palette.dark ? '#1f3616' : '#e9f6e2')
                          : picked
                            ? (palette.dark ? '#3b1c1d' : '#fdecea')
                            : palette.muted,
                      },
                    ]}
                  >
                    <Text style={[styles.optionText, { color: palette.foreground }]}>
                      {opt.text}
                      {isCorrect ? ' (Correct)' : picked ? ' (Your choice)' : ''}
                    </Text>
                  </View>
                );
              })}
              {qr.explanation ? (
                <Text style={[styles.explanation, { color: palette.mutedForeground }]}>
                  {qr.explanation}
                </Text>
              ) : null}
            </Card>
          );
        })}
      </View>
    );
  }

  return (
    <View style={{ gap: spacing.md }}>
      {error ? <Banner message={error} tone="destructive" /> : null}
      {!enrolled ? (
        <Banner message="Enroll in the course to submit graded quiz attempts." tone="primary" />
      ) : null}

      <Card>
        <Text style={[styles.meta, { color: palette.mutedForeground }]}>
          {questions.length} questions · Pass mark {passPercent}% · Answered {answeredCount}/
          {questions.length}
        </Text>
      </Card>

      {questions.map((q, idx) => {
        const picked = answers[q.id] ?? [];
        return (
          <Card key={q.id}>
            <Text style={[styles.questionTitle, { color: palette.foreground }]}>
              {idx + 1}. {q.text}
            </Text>
            {q.allowMultiple ? (
              <Text style={[styles.meta, { color: palette.mutedForeground }]}>
                Select all that apply
              </Text>
            ) : null}
            <View style={{ gap: spacing.xs }}>
              {q.options.map((opt) => {
                const selected = picked.includes(opt.id);
                return (
                  <TouchableOpacity
                    key={opt.id}
                    onPress={() => toggleOption(q, opt.id)}
                    style={[
                      styles.optionBox,
                      {
                        borderColor: selected ? palette.primary : palette.border,
                        backgroundColor: selected ? palette.primaryLight : palette.muted,
                      },
                    ]}
                  >
                    <Text style={[styles.optionText, { color: palette.foreground }]}>
                      {opt.text}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Card>
        );
      })}

      <AppButton
        title="Submit Quiz"
        disabled={!enrolled || answeredCount < questions.length}
        loading={submitting}
        onPress={() => void handleSubmit()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  resultScore: {
    fontFamily: fonts.bold,
    fontSize: 20,
    letterSpacing: -0.3,
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  questionTitle: {
    ...typography.subheading,
  },
  meta: {
    ...typography.bodyMuted,
  },
  optionBox: {
    padding: 14,
    borderRadius: radii.md,
    borderWidth: 1.5,
  },
  optionText: {
    fontFamily: fonts.medium,
    fontSize: 14.5,
    lineHeight: 20,
  },
  explanation: {
    ...typography.bodyMuted,
  },
});
