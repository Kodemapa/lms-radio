import {
  type LiveClassSummary,
  type PlayerLessonDetail,
  type VideoCheckpoint,
} from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Monitor,
  Radio,
  SkipForward,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { learningApi, liveApi } from '../../api/endpoints';
import { AppButton, Badge, Banner, Card, LoadingView, Screen } from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { spacing, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';
import { AssignmentLessonView } from './AssignmentLessonView';
import { PdfViewerView } from './PdfViewerView';
import { QuizLessonView } from './QuizLessonView';
import { VideoPlayerView } from './VideoPlayerView';

type Props = NativeStackScreenProps<AppStackParamList, 'LessonPlayer'>;

export function LessonPlayerScreen({ route, navigation }: Props) {
  const { lessonId, courseSlug, courseTitle } = route.params;
  const palette = usePalette();

  const [lesson, setLesson] = useState<PlayerLessonDetail | null>(null);
  const [liveClasses, setLiveClasses] = useState<LiveClassSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [skipping, setSkipping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (keepContent = false) => {
    // Swapping in the loading view would reset the scroll position.
    if (!keepContent) setLoading(true);
    setError(null);
    try {
      const detail = await learningApi.lesson(lessonId);
      setLesson(detail);
      navigation.setOptions({ title: detail.title });
      if (detail.kind === 'LIVE_CLASS') {
        const list = await liveApi.forLesson(lessonId);
        setLiveClasses(list.items);
      } else {
        setLiveClasses([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load lesson.');
    } finally {
      setLoading(false);
    }
  }, [lessonId, navigation]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSkip = async () => {
    if (!lesson) return;
    setSkipping(true);
    setError(null);
    try {
      await learningApi.skipLesson(lesson.id);
      if (lesson.nextLessonId) {
        navigation.replace('LessonPlayer', {
          lessonId: lesson.nextLessonId,
          courseSlug,
          courseTitle,
        });
      } else {
        await load(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to skip this lesson.');
    } finally {
      setSkipping(false);
    }
  };

  const handleCheckpointsChange = (next: VideoCheckpoint[]) => {
    setLesson((prev) => (prev ? { ...prev, checkpoints: next } : prev));
  };

  const handleCompletedChange = (completed: boolean) => {
    setLesson((prev) =>
      prev ? { ...prev, progress: { ...prev.progress, completed } } : prev,
    );
  };

  if (loading) {
    return <LoadingView label="Loading lesson..." />;
  }

  if (!lesson) {
    return (
      <Screen>
        <Banner message={error ?? 'Lesson unavailable.'} tone="destructive" />
        <AppButton title="Retry" onPress={() => void load()} />
      </Screen>
    );
  }

  return (
    <Screen>
      {error ? <Banner message={error} tone="destructive" /> : null}

      <Card>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.courseMeta, { color: palette.mutedForeground }]}>
              {lesson.course.title}
            </Text>
            <Text style={[styles.title, { color: palette.foreground }]}>{lesson.title}</Text>
          </View>
          {lesson.progress.completed ? (
            <Badge label="Completed" tone="success" />
          ) : lesson.progress.skipped ? (
            <Badge label="Skipped" tone="accent" />
          ) : (
            <Badge label={lesson.kind.replace('_', ' ')} tone="primary" />
          )}
        </View>
        {lesson.description ? (
          <Text style={[styles.desc, { color: palette.mutedForeground }]}>
            {lesson.description}
          </Text>
        ) : null}
      </Card>

      {lesson.kind === 'VIDEO' && lesson.media ? (
        <VideoPlayerView
          lessonId={lesson.id}
          assetId={lesson.media.assetId}
          title={lesson.title}
          initialPositionSec={lesson.progress.positionSec}
          initialCompleted={lesson.progress.completed}
          enrolled={lesson.enrolled}
          checkpoints={lesson.checkpoints}
          onCheckpointsChange={handleCheckpointsChange}
          onCompletedChange={handleCompletedChange}
        />
      ) : null}

      {lesson.kind === 'PDF' && lesson.media ? (
        <PdfViewerView
          lessonId={lesson.id}
          assetId={lesson.media.assetId}
          enrolled={lesson.enrolled}
          completed={lesson.progress.completed}
          onCompletedChange={handleCompletedChange}
        />
      ) : null}

      {lesson.kind === 'QUIZ' && lesson.exam ? (
        <Card>
          <View style={styles.noticeRow}>
            <Monitor size={20} color={palette.primary} />
            <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
              Proctored Exam Lesson
            </Text>
          </View>
          <Text style={[styles.desc, { color: palette.mutedForeground }]}>
            Proctored exams require webcam monitoring and desktop browser controls. Please open{' '}
            {lesson.course.title} on the web portal to start or resume this exam sitting.
          </Text>
        </Card>
      ) : lesson.kind === 'QUIZ' && lesson.quiz ? (
        <QuizLessonView
          lessonId={lesson.id}
          passPercent={lesson.quiz.passPercent}
          questions={lesson.quiz.questions}
          initialResult={lesson.quiz.lastResult}
          enrolled={lesson.enrolled}
          onCompletedChange={handleCompletedChange}
        />
      ) : null}

      {lesson.kind === 'ASSIGNMENT' && lesson.assignment ? (
        <AssignmentLessonView
          lessonId={lesson.id}
          instructions={lesson.assignment.instructions}
          points={lesson.assignment.points}
          submissionKinds={lesson.assignment.submissionKinds}
          initialSubmission={lesson.assignment.submission}
          enrolled={lesson.enrolled}
          onCompletedChange={handleCompletedChange}
        />
      ) : null}

      {lesson.kind === 'LIVE_CLASS' ? (
        <Card>
          <View style={styles.noticeRow}>
            <Radio size={18} color={palette.primary} />
            <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
              Linked Live Classes
            </Text>
          </View>
          {liveClasses.length === 0 ? (
            <Text style={[styles.desc, { color: palette.mutedForeground }]}>
              No live class sessions are scheduled for this lesson yet.
            </Text>
          ) : (
            liveClasses.map((cls) => (
              <Card key={cls.id} muted>
                <View style={styles.headerRow}>
                  <Text style={[styles.liveTitle, { color: palette.foreground, flex: 1 }]}>
                    {cls.title}
                  </Text>
                  <Badge
                    label={cls.status}
                    tone={
                      cls.status === 'LIVE'
                        ? 'success'
                        : cls.status === 'CANCELLED'
                          ? 'destructive'
                          : 'neutral'
                    }
                  />
                </View>
                <Text style={[styles.courseMeta, { color: palette.mutedForeground }]}>
                  {formatDateTime(cls.startsAt)} · {cls.durationMin} min
                </Text>
                <View style={styles.liveActions}>
                  {cls.registrationMode !== 'OFF' ? (
                    <AppButton
                      title={cls.registered ? 'Registration' : 'Register'}
                      variant="secondary"
                      onPress={() =>
                        navigation.navigate('LiveRegistration', {
                          liveClassId: cls.id,
                          title: cls.title,
                        })
                      }
                      style={{ flex: 1 }}
                    />
                  ) : null}
                  <AppButton
                    title="Open Classroom"
                    onPress={() =>
                      navigation.navigate('LiveClassroom', {
                        liveClassId: cls.id,
                        title: cls.title,
                      })
                    }
                    style={{ flex: 1 }}
                  />
                </View>
              </Card>
            ))
          )}
        </Card>
      ) : null}

      {lesson.kind === 'IMAGING' || lesson.kind === 'SIMULATOR' ? (
        <Card>
          <View style={styles.noticeRow}>
            <Monitor size={20} color={palette.primary} />
            <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
              Interactive {lesson.kind === 'IMAGING' ? 'DICOM Case' : 'Simulator'}
            </Text>
          </View>
          <Text style={[styles.desc, { color: palette.mutedForeground }]}>
            {lesson.imaging
              ? `${lesson.imaging.instructions} Interactive ultrasound caliper measurement requires a desktop or tablet browser.`
              : 'Interactive simulator exercises are completed on the desktop web portal.'}
          </Text>
          {lesson.enrolled && !lesson.progress.completed && lesson.skippable ? (
            <AppButton
              title="Skip on Mobile"
              variant="secondary"
              loading={skipping}
              onPress={() => void handleSkip()}
              icon={<SkipForward size={16} color={palette.primary} />}
            />
          ) : null}
        </Card>
      ) : null}

      {lesson.resources.length > 0 ? (
        <Card>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Lesson Resources</Text>
          <View style={{ gap: spacing.xs }}>
            {lesson.resources.map((res, idx) => (
              <TouchableOpacity
                key={`${res.url}-${idx}`}
                onPress={() => void Linking.openURL(res.url)}
                style={[styles.resourceRow, { borderColor: palette.border }]}
              >
                <Text style={[styles.resourceTitle, { color: palette.primary }]}>
                  {res.title}
                </Text>
                <ExternalLink size={16} color={palette.primary} />
              </TouchableOpacity>
            ))}
          </View>
        </Card>
      ) : null}

      <View style={styles.navBar}>
        <AppButton
          title="Previous"
          variant="secondary"
          disabled={!lesson.prevLessonId}
          icon={<ChevronLeft size={16} color={palette.primary} />}
          onPress={() => {
            if (!lesson.prevLessonId) return;
            navigation.replace('LessonPlayer', {
              lessonId: lesson.prevLessonId,
              courseSlug,
              courseTitle,
            });
          }}
          style={{ flex: 1 }}
        />
        {lesson.skippable && !lesson.progress.completed && lesson.enrolled ? (
          <AppButton
            title="Skip"
            variant="ghost"
            loading={skipping}
            onPress={() => void handleSkip()}
          />
        ) : null}
        <AppButton
          title={lesson.nextLessonId ? 'Next' : 'Finish'}
          disabled={!lesson.nextLessonId && !lesson.progress.completed}
          icon={
            lesson.nextLessonId ? (
              <ChevronRight size={16} color={palette.primaryForeground} />
            ) : (
              <CheckCircle2 size={16} color={palette.primaryForeground} />
            )
          }
          onPress={() => {
            if (lesson.nextLessonId) {
              navigation.replace('LessonPlayer', {
                lessonId: lesson.nextLessonId,
                courseSlug,
                courseTitle,
              });
            } else {
              navigation.navigate('CourseOutline', { slug: courseSlug, title: courseTitle });
            }
          }}
          style={{ flex: 1 }}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  courseMeta: {
    fontSize: 12,
    fontWeight: '500',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    marginTop: 2,
  },
  desc: {
    fontSize: 14,
    lineHeight: 20,
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  liveTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  liveActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  resourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.sm,
    borderRadius: 8,
    borderWidth: 1,
    gap: spacing.sm,
  },
  resourceTitle: {
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
    flexShrink: 1,
  },
  navBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    alignItems: 'center',
  },
});
