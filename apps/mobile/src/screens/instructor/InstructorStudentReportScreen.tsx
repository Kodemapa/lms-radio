import { type LearnerReport } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { instructorApi } from '../../api/instructor-endpoints';
import { Badge, Banner, Card, LoadingView, ProgressBar, Screen } from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { usePalette } from '../../theme/tokens';
import { formatDurationShort } from '../../utils/format';

type Props = NativeStackScreenProps<AppStackParamList, 'InstructorStudentReport'>;

export function InstructorStudentReportScreen({ route, navigation }: Props) {
  const { courseId, userId, studentName } = route.params;
  const palette = usePalette();
  const [report, setReport] = useState<LearnerReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      if (studentName) navigation.setOptions({ title: studentName });
      const data = await instructorApi.studentReport(courseId, userId);
      setReport(data);
      navigation.setOptions({ title: data.learner.displayName });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load student report.');
    } finally {
      setLoading(false);
    }
  }, [courseId, navigation, studentName, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <LoadingView label="Loading student report…" />;
  if (!report) {
    return (
      <Screen>
        <Banner message={error ?? 'Report unavailable.'} />
      </Screen>
    );
  }

  return (
    <Screen refreshing={false} onRefresh={() => void load()}>
      {error ? <Banner message={error} /> : null}

      <Card tone="wash">
        <Text style={{ color: palette.foreground, fontSize: 18, fontFamily: 'Inter_700Bold' }}>
          {report.learner.displayName}
        </Text>
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>{report.course.title}</Text>
        <ProgressBar percent={report.overview.percent} />
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
          {report.overview.completedLessons} of {report.overview.totalLessons} lessons completed (
          {report.overview.percent}%) · Watched {formatDurationShort(report.overview.watchedSec)}
          {report.overview.averageQuizScore !== null
            ? ` · Quiz avg ${report.overview.averageQuizScore}%`
            : ''}
        </Text>
      </Card>

      {report.topics.length > 0 ? (
        <Card>
          <Text style={[styles.heading, { color: palette.foreground }]}>Topic mastery</Text>
          {report.topics.map((t) => (
            <View key={t.topicId ?? t.name ?? 'untagged'} style={styles.rowBetween}>
              <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, flex: 1 }}>
                {t.name ?? 'Untagged'}
              </Text>
              <Badge
                label={t.answered > 0 ? `${t.percent}% (${t.correct}/${t.answered})` : 'No data'}
                tone={t.level === 'STRONG' ? 'success' : t.level === 'NEEDS_WORK' ? 'destructive' : 'primary'}
              />
            </View>
          ))}
        </Card>
      ) : null}

      {report.chapters.map((ch) => (
        <Card key={ch.id}>
          <View style={styles.rowBetween}>
            <Text style={[styles.heading, { color: palette.foreground, flex: 1 }]}>{ch.title}</Text>
            <Badge label={`${ch.completed}/${ch.total}`} tone="primary" />
          </View>
          {ch.lessons.map((l) => {
            const best = l.quiz?.bestScore ?? l.imaging?.bestScore ?? null;
            return (
              <View key={l.id} style={[styles.subRow, { borderTopColor: palette.border }]}>
                <View style={styles.rowBetween}>
                  <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold', flex: 1 }}>
                    {l.title}
                  </Text>
                  <Badge
                    label={l.status}
                    tone={l.status === 'COMPLETED' ? 'success' : 'neutral'}
                  />
                </View>
                {best !== null ? (
                  <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                    Best score: {best}% ({(l.quiz ?? l.imaging)?.attempts ?? 0} attempts)
                  </Text>
                ) : null}
              </View>
            );
          })}
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  subRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, gap: 3 },
});
