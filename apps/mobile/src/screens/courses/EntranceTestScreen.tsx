import { type EntrancePaper, type EntranceResult, type EntranceStatus } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ApiError } from '../../api/client';
import { catalogueApi, learningApi } from '../../api/endpoints';
import { AppButton, Badge, Banner, Card, LoadingView, Screen } from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { radii, usePalette } from '../../theme/tokens';

type Props = NativeStackScreenProps<AppStackParamList, 'EntranceTest'>;

export function EntranceTestScreen({ route, navigation }: Props) {
  const { slug, title } = route.params;
  const palette = usePalette();
  const [status, setStatus] = useState<EntranceStatus | null>(null);
  const [paper, setPaper] = useState<EntrancePaper | null>(null);
  const [answers, setAnswers] = useState<Record<string, number[]>>({});
  const [result, setResult] = useState<EntranceResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      setError(null);
      setStatus(await learningApi.entranceStatus(slug));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load entrance test.');
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const startAttempt = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const next = await learningApi.startEntrance(slug);
      setPaper(next);
      setAnswers({});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to start entrance test.');
    } finally {
      setBusy(false);
    }
  };

  const toggleOption = (qId: string, optKey: number, allowMultiple: boolean) => {
    setAnswers((prev) => {
      const current = prev[qId] ?? [];
      if (!allowMultiple) return { ...prev, [qId]: [optKey] };
      const exists = current.includes(optKey);
      return {
        ...prev,
        [qId]: exists ? current.filter((k) => k !== optKey) : [...current, optKey],
      };
    });
  };

  const submitPaper = async () => {
    if (!paper) return;
    setBusy(true);
    setError(null);
    try {
      const res = await learningApi.submitEntrance(slug, paper.attemptId, answers);
      setResult(res);
      setPaper(null);
      if (res.passed) {
        await catalogueApi.enrollFree(slug).catch(() => undefined);
      }
      await loadStatus();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to submit entrance test.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingView label="Loading entrance test…" />;

  return (
    <Screen>
      <Text style={[styles.heading, { color: palette.foreground }]}>{title}</Text>
      {error ? <Banner message={error} /> : null}

      {result ? (
        <Card>
          <Badge label={result.passed ? 'PASSED' : 'NOT PASSED'} tone={result.passed ? 'success' : 'destructive'} />
          <Text style={[styles.score, { color: palette.foreground }]}>
            {result.scorePercent}% ({result.correctCount} / {result.total} correct)
          </Text>
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
            Pass mark: {result.passPercent}%
          </Text>
          {result.passed ? (
            <AppButton
              title="Open course outline"
              onPress={() => navigation.replace('CourseOutline', { slug, title })}
            />
          ) : null}
        </Card>
      ) : null}

      {paper ? (
        <>
          {paper.questions.map((q, idx) => {
            const picked = answers[q.id] ?? [];
            return (
              <Card key={q.id}>
                <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                  Question {idx + 1} of {paper.questions.length}
                </Text>
                <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold', lineHeight: 21 }}>
                  {q.text}
                </Text>
                <View style={styles.optionsCol}>
                  {q.options.map((opt) => {
                    const selected = picked.includes(opt.key);
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        onPress={() => toggleOption(q.id, opt.key, q.allowMultiple)}
                        style={[
                          styles.optionBtn,
                          {
                            borderColor: selected ? palette.primary : palette.border,
                            backgroundColor: selected ? palette.primaryLight : palette.card,
                          },
                        ]}
                      >
                        <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 14 }}>{opt.text}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </Card>
            );
          })}
          <AppButton title="Submit entrance test" onPress={submitPaper} loading={busy} />
        </>
      ) : status ? (
        <Card>
          <Text style={{ color: palette.foreground, fontSize: 16, fontFamily: 'Inter_600SemiBold' }}>
            Entrance examination
          </Text>
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
            {status.questionCount} questions · Pass mark {status.passPercent}% · Attempts used:{' '}
            {status.attemptsUsed}
            {status.maxAttempts !== null ? ` / ${status.maxAttempts}` : ''}
          </Text>
          {status.passed ? (
            <AppButton
              title="Go to course outline"
              onPress={() => navigation.replace('CourseOutline', { slug, title })}
            />
          ) : (
            <AppButton
              title={status.openAttemptId ? 'Resume attempt' : 'Start entrance test'}
              onPress={startAttempt}
              loading={busy}
            />
          )}
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 20, fontFamily: 'Inter_700Bold' },
  score: { fontSize: 22, fontFamily: 'Inter_700Bold' },
  optionsCol: { gap: 8, marginTop: 4 },
  optionBtn: { borderWidth: 1, borderRadius: radii.md, padding: 12 },
});
