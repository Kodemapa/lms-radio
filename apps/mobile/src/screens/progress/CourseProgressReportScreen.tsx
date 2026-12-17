import { type LearnerReport, type TopicMastery } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { BarChart2, Clock, Target } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { learningApi } from '../../api/endpoints';
import {
  AppButton,
  Badge,
  Banner,
  Card,
  LoadingView,
  ProgressBar,
  Screen,
} from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { spacing, usePalette } from '../../theme/tokens';
import { formatDateTime, formatDurationShort } from '../../utils/format';

type Props = NativeStackScreenProps<AppStackParamList, 'CourseProgressReport'>;

function masteryBadge(level: TopicMastery['level']) {
  switch (level) {
    case 'STRONG':
      return { label: 'Strong', tone: 'success' as const };
    case 'DEVELOPING':
      return { label: 'Developing', tone: 'primary' as const };
    case 'NEEDS_WORK':
      return { label: 'Needs Work', tone: 'destructive' as const };
    case 'NOT_ENOUGH_DATA':
      return { label: 'Need More Qs', tone: 'neutral' as const };
  }
}

export function CourseProgressReportScreen({ route, navigation }: Props) {
  const { slug } = route.params;
  const palette = usePalette();
  const [report, setReport] = useState<LearnerReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      const data = await learningApi.courseReport(slug);
      setReport(data);
      navigation.setOptions({ title: `${data.course.title} Progress` });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load learning report.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [navigation, slug]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return <LoadingView label="Generating learning report..." />;
  }

  if (!report) {
    return (
      <Screen>
        <Banner message={error ?? 'Report unavailable.'} tone="destructive" />
        <AppButton title="Retry" onPress={() => void load()} />
      </Screen>
    );
  }

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      {error ? <Banner message={error} tone="destructive" /> : null}

      <Card>
        <View style={styles.headerRow}>
          <Text style={[styles.title, { color: palette.foreground }]}>{report.course.title}</Text>
          <Badge label={`${report.overview.percent}%`} tone="primary" />
        </View>
        <ProgressBar percent={report.overview.percent} />
        <Text style={[styles.meta, { color: palette.mutedForeground }]}>
          {report.overview.completedLessons}/{report.overview.totalLessons} lessons complete
          {report.overview.lastActivityAt
            ? ` · Active ${formatDateTime(report.overview.lastActivityAt)}`
            : ''}
        </Text>

        <View style={styles.statsGrid}>
          <View style={[styles.statBox, { backgroundColor: palette.muted }]}>
            <Clock size={16} color={palette.primary} />
            <Text style={[styles.statValue, { color: palette.foreground }]}>
              {formatDurationShort(report.overview.watchedSec)}
            </Text>
            <Text style={[styles.statLabel, { color: palette.mutedForeground }]}>Watched</Text>
          </View>
          <View style={[styles.statBox, { backgroundColor: palette.muted }]}>
            <BarChart2 size={16} color={palette.primary} />
            <Text style={[styles.statValue, { color: palette.foreground }]}>
              {report.overview.averageQuizScore !== null
                ? `${report.overview.averageQuizScore}%`
                : '—'}
            </Text>
            <Text style={[styles.statLabel, { color: palette.mutedForeground }]}>Avg Quiz</Text>
          </View>
          <View style={[styles.statBox, { backgroundColor: palette.muted }]}>
            <Target size={16} color={palette.primary} />
            <Text style={[styles.statValue, { color: palette.foreground }]}>
              {report.overview.checkpointFirstTryPercent !== null
                ? `${report.overview.checkpointFirstTryPercent}%`
                : '—'}
            </Text>
            <Text style={[styles.statLabel, { color: palette.mutedForeground }]}>1st-Try CP</Text>
          </View>
        </View>
      </Card>

      {report.topics.length > 0 ? (
        <Card>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Topic Mastery</Text>
          <View style={{ gap: spacing.sm }}>
            {report.topics.map((topic, idx) => {
              const badge = masteryBadge(topic.level);
              return (
                <View
                  key={topic.topicId ?? `untagged-${idx}`}
                  style={[styles.topicRow, { borderColor: palette.border }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowTitle, { color: palette.foreground }]}>
                      {topic.name ?? 'General Questions'}
                    </Text>
                    <Text style={[styles.meta, { color: palette.mutedForeground }]}>
                      {topic.correct}/{topic.answered} correct ({topic.percent}%)
                    </Text>
                  </View>
                  <Badge label={badge.label} tone={badge.tone} />
                </View>
              );
            })}
          </View>
        </Card>
      ) : null}

      {report.chapters.map((ch) => (
        <Card key={ch.id}>
          <View style={styles.headerRow}>
            <Text style={[styles.sectionTitle, { color: palette.foreground }]}>{ch.title}</Text>
            <Text style={[styles.meta, { color: palette.mutedForeground }]}>
              {ch.completed}/{ch.total}
            </Text>
          </View>
          <View style={{ gap: spacing.xs }}>
            {ch.lessons.map((l) => (
              <View
                key={l.id}
                style={[styles.lessonRow, { backgroundColor: palette.muted }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowTitle, { color: palette.foreground }]}>{l.title}</Text>
                  <Text style={[styles.meta, { color: palette.mutedForeground }]}>
                    {l.kind.replace('_', ' ')} · {l.views} views
                    {l.video ? ` · ${formatDurationShort(l.video.watchedSec)} watched` : ''}
                    {l.quiz?.bestScore !== null && l.quiz?.bestScore !== undefined
                      ? ` · Best quiz ${l.quiz.bestScore}%`
                      : ''}
                  </Text>
                </View>
                <Badge
                  label={l.status.replace('_', ' ')}
                  tone={
                    l.status === 'COMPLETED'
                      ? 'success'
                      : l.status === 'SKIPPED'
                        ? 'accent'
                        : l.status === 'IN_PROGRESS'
                          ? 'primary'
                          : 'neutral'
                  }
                />
              </View>
            ))}
          </View>
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  title: {
    fontSize: 17,
    fontFamily: 'Inter_600SemiBold',
    flex: 1,
  },
  sectionTitle: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
  meta: {
    fontFamily: 'Inter_400Regular', fontSize: 12,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  statBox: {
    flex: 1,
    minWidth: 92,
    padding: spacing.sm,
    borderRadius: 10,
    alignItems: 'center',
    gap: 4,
  },
  statValue: {
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
  },
  statLabel: {
    fontFamily: 'Inter_400Regular', fontSize: 12,
  },
  topicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    padding: spacing.sm,
    borderRadius: 10,
    borderWidth: 1,
    gap: spacing.sm,
  },
  lessonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    padding: spacing.sm,
    borderRadius: 10,
    gap: spacing.sm,
  },
  rowTitle: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
});
