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

/** Same wording as the desktop/web entrance test (messages/en.json → Entrance). */
const NO_ATTEMPTS = "You've used all your attempts. Please contact the course team.";
const ENTRANCE_ERRORS: Record<string, string> = {
  NO_ATTEMPTS_LEFT: NO_ATTEMPTS,
  ALREADY_PASSED: "You've already passed the entrance test.",
  NO_ENTRANCE_TEST: "This course doesn't have an entrance test.",
  EMPTY_POOL: "The entrance test isn't ready yet. Please contact the course team.",
  ALREADY_SUBMITTED: 'This attempt has already been submitted.',
};

function entranceError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.code && ENTRANCE_ERRORS[err.code]) return ENTRANCE_ERRORS[err.code]!;
  return fallback;
}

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
    // Repeated taps while a request is running start only one attempt.
    if (busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const next = await learningApi.startEntrance(slug);
      setPaper(next);
      setAnswers({});
    } catch (err) {
      setError(entranceError(err, 'Unable to start entrance test.'));
      // The server's count may have moved on (another device, or the last attempt): refresh it.
      if (err instanceof ApiError && (err.code === 'NO_ATTEMPTS_LEFT' || err.code === 'ALREADY_PASSED')) await loadStatus();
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
    if (!paper || busy) return;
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
      setError(entranceError(err, 'Unable to submit entrance test.'));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingView label="Loading entrance test…" />;

  // An open attempt can always be resumed; otherwise a new one needs an attempt left (as on desktop).
  const attemptsLeft =
    !!status && (status.maxAttempts === null || status.attemptsUsed < status.maxAttempts || !!status.openAttemptId);

  return (
    <Screen>
      <Text style={[styles.heading, { color: palette.foreground }]}>{title}</Text>
      {error && error !== NO_ATTEMPTS ? <Banner message={error} /> : null}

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
          ) : attemptsLeft ? (
            <AppButton
              title={status.openAttemptId ? 'Resume attempt' : 'Start entrance test'}
              onPress={startAttempt}
              loading={busy}
              disabled={busy}
            />
          ) : (
            <Text accessibilityRole="alert" style={{ color: palette.destructive, fontFamily: 'Inter_500Medium', fontSize: 14 }}>
              {NO_ATTEMPTS}
            </Text>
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
