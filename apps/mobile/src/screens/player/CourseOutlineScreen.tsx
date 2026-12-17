import { type PlayerLesson, type PlayerOutline } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  Award,
  BarChart2,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Lock,
  PlayCircle,
  Radio,
  Scan,
  SkipForward,
  Video,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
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
import { formatDurationShort } from '../../utils/format';

type Props = NativeStackScreenProps<AppStackParamList, 'CourseOutline'>;

function kindIcon(kind: PlayerLesson['kind'], color: string) {
  switch (kind) {
    case 'VIDEO':
      return <PlayCircle size={18} color={color} />;
    case 'PDF':
      return <FileText size={18} color={color} />;
    case 'LIVE_CLASS':
      return <Radio size={18} color={color} />;
    case 'QUIZ':
      return <ClipboardCheck size={18} color={color} />;
    case 'ASSIGNMENT':
      return <FileText size={18} color={color} />;
    case 'IMAGING':
    case 'SIMULATOR':
      return <Scan size={18} color={color} />;
  }
}

export function CourseOutlineScreen({ route, navigation }: Props) {
  const { slug } = route.params;
  const palette = usePalette();
  const [outline, setOutline] = useState<PlayerOutline | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      const data = await learningApi.outline(slug);
      setOutline(data);
      navigation.setOptions({ title: data.course.title });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load course outline.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [navigation, slug]);

  useEffect(() => {
    void load();
    const unsub = navigation.addListener('focus', () => {
      void load();
    });
    return unsub;
  }, [load, navigation]);

  const handleClaimCert = async () => {
    if (!outline) return;
    setClaiming(true);
    setError(null);
    try {
      const { serial } = await learningApi.claimCertificate(outline.course.slug);
      await load();
      navigation.navigate('Certificate', { serial });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to claim certificate.');
    } finally {
      setClaiming(false);
    }
  };

  if (loading) {
    return <LoadingView label="Loading curriculum..." />;
  }

  if (!outline) {
    return (
      <Screen>
        <Banner message={error ?? 'Course outline unavailable.'} tone="destructive" />
        <AppButton title="Retry" onPress={() => void load()} />
      </Screen>
    );
  }

  const allCompleted = outline.progress.percent >= 100 && outline.progress.total > 0;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      {error ? <Banner message={error} tone="destructive" /> : null}

      <Card>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.courseTitle, { color: palette.foreground }]}>
              {outline.course.title}
            </Text>
            <Text style={[styles.subText, { color: palette.mutedForeground }]}>
              {outline.progress.completed} of {outline.progress.total} lessons completed (
              {outline.progress.percent}%)
            </Text>
          </View>
          <Badge label={`${outline.progress.percent}%`} tone="primary" />
        </View>
        <ProgressBar percent={outline.progress.percent} />

        <View style={styles.actionsRow}>
          {outline.resumeLessonId ? (
            <AppButton
              title="Resume Lesson"
              onPress={() =>
                navigation.navigate('LessonPlayer', {
                  lessonId: outline.resumeLessonId!,
                  courseSlug: outline.course.slug,
                  courseTitle: outline.course.title,
                })
              }
              icon={<Video size={16} color={palette.primaryForeground} />}
              style={{ flex: 1, minWidth: 140 }}
            />
          ) : null}
          {outline.enrolled ? (
            <AppButton
              title="Progress"
              variant="secondary"
              onPress={() =>
                navigation.navigate('CourseProgressReport', {
                  slug: outline.course.slug,
                  title: outline.course.title,
                })
              }
              icon={<BarChart2 size={16} color={palette.primary} />}
            />
          ) : null}
        </View>

        {outline.certificateSerial ? (
          <AppButton
            title="View Certificate"
            variant="secondary"
            onPress={() =>
              navigation.navigate('Certificate', { serial: outline.certificateSerial! })
            }
            icon={<Award size={16} color={palette.primary} />}
          />
        ) : allCompleted && outline.enrolled ? (
          <AppButton
            title="Claim Certificate"
            loading={claiming}
            onPress={() => void handleClaimCert()}
            icon={<Award size={16} color={palette.primaryForeground} />}
          />
        ) : null}
      </Card>

      {outline.entrance && !outline.entrance.passed ? (
        <Card>
          <Banner
            tone="primary"
            message="Pass the entrance test to unlock course lessons beyond previews."
          />
          <AppButton
            title="Take Entrance Test"
            onPress={() =>
              navigation.navigate('EntranceTest', {
                slug: outline.course.slug,
                title: outline.course.title,
              })
            }
          />
        </Card>
      ) : null}

      {outline.chapters.map((chapter) => (
        <Card key={chapter.id}>
          <Text style={[styles.chapterTitle, { color: palette.foreground }]}>{chapter.title}</Text>
          <View style={{ gap: spacing.xs }}>
            {chapter.lessons.map((lesson) => {
              const blocked = lesson.locked;
              return (
                <TouchableOpacity
                  key={lesson.id}
                  disabled={blocked}
                  onPress={() =>
                    navigation.navigate('LessonPlayer', {
                      lessonId: lesson.id,
                      courseSlug: outline.course.slug,
                      courseTitle: outline.course.title,
                    })
                  }
                  style={[
                    styles.lessonRow,
                    {
                      borderColor: palette.border,
                      backgroundColor: blocked ? palette.background : palette.muted,
                      opacity: blocked ? 0.65 : 1,
                    },
                  ]}
                >
                  <View style={styles.lessonLeft}>
                    {blocked ? (
                      <Lock size={18} color={palette.mutedForeground} />
                    ) : lesson.completed ? (
                      <CheckCircle2 size={18} color={palette.success} />
                    ) : lesson.skipped ? (
                      <SkipForward size={18} color={palette.accent} />
                    ) : (
                      kindIcon(lesson.kind, palette.primary)
                    )}
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[styles.lessonTitle, { color: palette.foreground }]}
                      >
                        {lesson.title}
                      </Text>
                      <Text style={[styles.lessonMeta, { color: palette.mutedForeground }]}>
                        {lesson.kind.replace('_', ' ')}
                        {lesson.durationSec ? ` · ${formatDurationShort(lesson.durationSec)}` : ''}
                        {lesson.completed
                          ? ' · Completed'
                          : lesson.skipped
                            ? ' · Skipped'
                            : ''}
                      </Text>
                    </View>
                  </View>
                  {!blocked ? <ChevronRight size={16} color={palette.mutedForeground} /> : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  courseTitle: {
    fontSize: 18,
    fontFamily: 'Inter_700Bold',
  },
  subText: {
    fontFamily: 'Inter_400Regular', fontSize: 13,
    marginTop: 4,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  chapterTitle: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
    marginBottom: 4,
  },
  lessonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.sm,
    borderRadius: 10,
    borderWidth: 1,
    gap: spacing.sm,
  },
  lessonLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  lessonTitle: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  lessonMeta: {
    fontFamily: 'Inter_400Regular', fontSize: 12,
    marginTop: 2,
  },
});
