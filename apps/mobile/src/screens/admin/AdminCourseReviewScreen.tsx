import { type AdminReviewHistory, type ReviewQueueItem } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { Check, Eye, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { adminApi } from '../../api/admin-endpoints';
import {
  AppButton,
  AppInput,
  Badge,
  Banner,
  Card,
  EmptyState,
  LoadingView,
  Screen,
} from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

type Props = NativeStackScreenProps<AppStackParamList, 'AdminCourseReview'>;

export function AdminCourseReviewScreen({ navigation }: Props) {
  const palette = usePalette();
  const [queue, setQueue] = useState<ReviewQueueItem[]>([]);
  const [history, setHistory] = useState<AdminReviewHistory | null>(null);
  const [page, setPage] = useState(1);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        setError(null);
        const [q, hist] = await Promise.all([
          adminApi.courseReviewQueue(),
          adminApi.courseReviewHistory(page, 10),
        ]);
        setQueue(q);
        setHistory(hist);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load course review queue.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [page],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const publish = async (course: ReviewQueueItem) => {
    setBusyId(course.id);
    setError(null);
    setNotice(null);
    try {
      await adminApi.publishCourse(course.id);
      setNotice(`Published "${course.title}".`);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish course.');
    } finally {
      setBusyId(null);
    }
  };

  const reject = async (course: ReviewQueueItem) => {
    const note = (notes[course.id] ?? '').trim();
    if (note.length < 3) {
      setError('Enter review feedback (at least 3 characters) to request changes.');
      return;
    }
    setBusyId(course.id);
    setError(null);
    setNotice(null);
    try {
      await adminApi.rejectCourse(course.id, note);
      setNotice(`Requested changes on "${course.title}".`);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyId(null);
    }
  };

  if (loading && !history) return <LoadingView label="Loading review queue…" />;

  const totalPages = history ? Math.max(1, Math.ceil(history.total / history.pageSize)) : 1;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
        Pending queue ({queue.length})
      </Text>

      {queue.length === 0 ? (
        <EmptyState title="Queue is clear" subtitle="No courses waiting for clinical review." />
      ) : (
        queue.map((course) => (
          <Card key={course.id}>
            <View style={styles.rowBetween}>
              <Badge label={course.level} tone="primary" />
              {course.submittedAt ? (
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                  Submitted {formatDateTime(course.submittedAt)}
                </Text>
              ) : null}
            </View>
            <Text style={{ color: palette.foreground, fontSize: 16, fontFamily: 'Inter_600SemiBold' }}>
              {course.title}
            </Text>
            {course.instructor ? (
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                Instructor: {course.instructor.displayName} · {course.lessonCount} lessons
              </Text>
            ) : null}
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
              {course.shortDescription}
            </Text>

            <AppButton
              title="Inspect course page"
              variant="outline"
              icon={<Eye size={14} color={palette.primary} />}
              onPress={() => navigation.navigate('CourseDetail', { slug: course.slug })}
            />

            <AppInput
              label="Change request note (required to reject)"
              value={notes[course.id] ?? ''}
              onChangeText={(txt) => setNotes((prev) => ({ ...prev, [course.id]: txt }))}
              placeholder="Specify missing clinical citations or edits needed…"
              autoCapitalize="sentences"
            />

            <View style={styles.actionsStack}>
              <AppButton
                title="Approve & publish"
                icon={<Check size={15} color={palette.primaryForeground} />}
                loading={busyId === course.id}
                disabled={busyId !== null}
                onPress={() => void publish(course)}
                style={styles.actionButton}
              />
              <AppButton
                title="Request changes"
                variant="destructive"
                icon={<X size={15} color={palette.destructiveForeground} />}
                loading={busyId === course.id}
                disabled={busyId !== null}
                onPress={() => void reject(course)}
                style={styles.actionButton}
              />
            </View>
          </Card>
        ))
      )}

      {history && history.items.length > 0 ? (
        <View style={{ gap: 10, marginTop: 6 }}>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
            Review activity ({history.total})
          </Text>
          {history.items.map((item) => (
            <Card key={item.course.id} muted>
              <View style={styles.rowBetween}>
                <Badge label={item.latest.kind} tone={item.latest.kind === 'PUBLISHED' ? 'success' : 'primary'} />
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                  {item.eventCount} events
                </Text>
              </View>
              <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold' }}>
                {item.course.title}
              </Text>
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                {item.instructorName ?? 'Faculty'} · {formatDateTime(item.latest.createdAt)}
                {item.latest.actorName ? ` · by ${item.latest.actorName}` : ''}
              </Text>
              {item.latest.note ? (
                <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>Note: {item.latest.note}</Text>
              ) : null}
            </Card>
          ))}

          {totalPages > 1 ? (
            <View style={styles.pagerRow}>
              <AppButton
                title="Prev"
                variant="outline"
                disabled={page <= 1}
                onPress={() => setPage((p) => Math.max(1, p - 1))}
              />
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                Page {page} of {totalPages}
              </Text>
              <AppButton
                title="Next"
                variant="outline"
                disabled={page >= totalPages}
                onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { fontSize: 17, fontFamily: 'Inter_600SemiBold' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  actionsStack: { gap: 10 },
  actionButton: { width: '100%' },
  pagerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
});
