import { type LiveQuizPaper, type QuizResult } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { Clock } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { liveApi } from '../../api/endpoints';
import { AppScrollView } from '../../components/AppScrollView';
import { ProtectedSurface } from '../../components/ProtectedSurface';
import { AppButton, Badge, Banner, Card, LoadingView, Screen } from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { useResponsive } from '../../theme/responsive';
import { spacing, usePalette } from '../../theme/tokens';
import { formatClock } from '../../utils/format';

type Props = NativeStackScreenProps<AppStackParamList, 'LiveQuiz'>;

export function LiveQuizScreen({ route, navigation }: Props) {
  const { launchId } = route.params;
  const palette = usePalette();
  const { gutter } = useResponsive();

  const [paper, setPaper] = useState<LiveQuizPaper | null>(null);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [submittedResult, setSubmittedResult] = useState<QuizResult | null>(null);
  const [remainingSec, setRemainingSec] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await liveApi.quizPaper(launchId);
      setPaper(data);
      setSubmittedResult(data.result);
      navigation.setOptions({ title: data.title });
      const diffMs = new Date(data.closesAt).getTime() - new Date(data.serverNow).getTime();
      setRemainingSec(Math.max(0, Math.floor(diffMs / 1000)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load live quiz.');
    } finally {
      setLoading(false);
    }
  }, [launchId, navigation]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!paper || paper.closed) return;
    const timer = setInterval(() => {
      setRemainingSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [paper]);

  const answeredCount = useMemo(
    () => (paper ? paper.questions.filter((q) => (answers[q.id]?.length ?? 0) > 0).length : 0),
    [answers, paper],
  );

  const toggleOption = (qId: string, optionId: string, allowMultiple: boolean) => {
    setAnswers((prev) => {
      const current = prev[qId] ?? [];
      if (allowMultiple) {
        return {
          ...prev,
          [qId]: current.includes(optionId)
            ? current.filter((x) => x !== optionId)
            : [...current, optionId],
        };
      }
      return { ...prev, [qId]: [optionId] };
    });
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const result = await liveApi.submitQuiz(launchId, answers);
      setSubmittedResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit live quiz.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <LoadingView label="Loading live quiz..." />;
  }

  if (!paper) {
    return (
      <Screen>
        <Banner message={error ?? 'Live quiz unavailable.'} tone="destructive" />
        <AppButton title="Retry" onPress={() => void load()} />
      </Screen>
    );
  }

  return (
    <Screen scroll={false}>
      <ProtectedSurface watermark={paper.watermark} style={{ flex: 1 }}>
        <AppScrollView contentContainerStyle={[styles.content, { paddingHorizontal: gutter }]}>
          {error ? <Banner message={error} tone="destructive" /> : null}

          <Card>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: palette.foreground }]}>{paper.title}</Text>
                <Text style={[styles.meta, { color: palette.mutedForeground }]}>
                  {paper.liveClassTitle} · Pass mark {paper.passPercent}%
                </Text>
              </View>
              <Badge
                label={paper.closed ? 'Closed' : formatClock(remainingSec)}
                tone={paper.closed ? 'neutral' : 'accent'}
              />
            </View>
            {!paper.closed ? (
              <View style={styles.timerRow}>
                <Clock size={14} color={palette.mutedForeground} />
                <Text style={[styles.meta, { color: palette.mutedForeground }]}>
                  Answered {answeredCount}/{paper.questions.length}
                </Text>
              </View>
            ) : null}
          </Card>

          {submittedResult ? (
            <Card>
              <View style={styles.rowBetween}>
                <Text style={[styles.scoreText, { color: palette.foreground }]}>
                  Score: {submittedResult.scorePercent}%
                </Text>
                <Badge
                  label={submittedResult.passed ? 'Passed' : 'Submitted'}
                  tone={submittedResult.passed ? 'success' : 'primary'}
                />
              </View>
              <Text style={[styles.meta, { color: palette.mutedForeground }]}>
                {paper.closed
                  ? 'Quiz closed. Full answer explanations are shown when released.'
                  : 'Your responses have been recorded.'}
              </Text>
              <AppButton
                title="Back to Classroom"
                variant="secondary"
                onPress={() => navigation.goBack()}
              />
            </Card>
          ) : (
            <>
              {paper.questions.map((q, idx) => {
                const picked = answers[q.id] ?? [];
                return (
                  <Card key={q.id}>
                    <Text style={[styles.questionText, { color: palette.foreground }]}>
                      {idx + 1}. {q.text}
                    </Text>
                    <View style={{ gap: spacing.xs }}>
                      {q.options.map((opt) => {
                        const selected = picked.includes(opt.id);
                        return (
                          <TouchableOpacity
                            key={opt.id}
                            disabled={paper.closed}
                            onPress={() => toggleOption(q.id, opt.id, q.allowMultiple)}
                            style={[
                              styles.optionCard,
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
                title="Submit Live Quiz"
                loading={submitting}
                disabled={paper.closed || answeredCount < paper.questions.length}
                onPress={() => void handleSubmit()}
              />
            </>
          )}
        </AppScrollView>
      </ProtectedSurface>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: 40,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  title: {
    fontSize: 17,
    fontFamily: 'Inter_600SemiBold',
  },
  meta: {
    fontFamily: 'Inter_400Regular', fontSize: 12,
    marginTop: 2,
  },
  timerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  scoreText: {
    fontSize: 20,
    fontFamily: 'Inter_700Bold',
  },
  questionText: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
    lineHeight: 21,
  },
  optionCard: {
    padding: spacing.md,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  optionText: {
    fontFamily: 'Inter_400Regular', fontSize: 14,
  },
});
