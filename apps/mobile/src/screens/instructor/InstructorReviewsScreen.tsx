import { REVIEW_REPORT_REASONS, type InstructorReview } from '@obgyn/types';
import { Flag, MessageSquare, Trash2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { instructorApi } from '../../api/instructor-endpoints';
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
import { radii, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

type Filter = 'all' | 'unanswered' | 'reported';

export function InstructorReviewsScreen() {
  const palette = usePalette();
  const [filter, setFilter] = useState<Filter>('all');
  const [reviews, setReviews] = useState<InstructorReview[]>([]);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [reportingKey, setReportingKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        setError(null);
        const list = await instructorApi.reviews(undefined, filter);
        setReviews(list);
        const init: Record<string, string> = {};
        for (const r of list) {
          init[`${r.courseId}:${r.userId}`] = r.reply ?? '';
        }
        setReplies(init);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load reviews.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [filter],
  );

  useEffect(() => {
    setLoading(true);
    void load(false);
  }, [load]);

  const saveReply = async (rev: InstructorReview, remove = false) => {
    const key = `${rev.courseId}:${rev.userId}`;
    const reply = remove ? null : (replies[key] ?? '').trim() || null;
    if (!remove && !reply) {
      setError('Enter a reply before saving.');
      return;
    }
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      await instructorApi.replyToReview(rev.courseId, rev.userId, reply);
      setNotice(remove ? 'Reply removed.' : 'Reply posted.');
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save reply.');
    } finally {
      setBusyKey(null);
    }
  };

  const report = async (rev: InstructorReview, reason: string) => {
    const key = `${rev.courseId}:${rev.userId}`;
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      await instructorApi.reportReview(rev.courseId, rev.userId, reason);
      setReportingKey(null);
      setNotice('Review reported to admins.');
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Report failed.');
    } finally {
      setBusyKey(null);
    }
  };

  if (loading && reviews.length === 0) return <LoadingView label="Loading learner reviews…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      <View style={styles.tabsRow}>
        {(['all', 'unanswered', 'reported'] as Filter[]).map((f) => {
          const active = filter === f;
          return (
            <TouchableOpacity
              key={f}
              onPress={() => setFilter(f)}
              style={[
                styles.tabChip,
                {
                  backgroundColor: active ? palette.primary : palette.card,
                  borderColor: active ? palette.primary : palette.border,
                },
              ]}
            >
              <Text style={{ color: active ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold', textTransform: 'capitalize' }}>
                {f}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      {reviews.length === 0 ? (
        <EmptyState title="No learner reviews match this filter" />
      ) : (
        reviews.map((rev) => {
          const key = `${rev.courseId}:${rev.userId}`;
          return (
            <Card key={key}>
              <View style={styles.rowBetween}>
                <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold', flex: 1 }}>
                  {rev.courseTitle}
                </Text>
                <Text style={{ color: palette.rating, fontFamily: 'Inter_600SemiBold' }}>{'★'.repeat(rev.rating)}</Text>
              </View>
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                {rev.authorName} · {formatDateTime(rev.createdAt)}
              </Text>
              {rev.comment ? (
                <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 }}>{rev.comment}</Text>
              ) : null}

              <View style={styles.badges}>
                {rev.hidden ? <Badge label="Hidden by Admin" tone="destructive" /> : null}
                {rev.reportedAt ? <Badge label={`Reported: ${rev.reportReason ?? ''}`} tone="accent" /> : null}
              </View>

              <AppInput
                label="Public reply"
                value={replies[key] ?? ''}
                onChangeText={(txt) => setReplies((prev) => ({ ...prev, [key]: txt }))}
                placeholder="Thank the learner or clarify clinical details…"
                multiline
                autoCapitalize="sentences"
              />

              <View style={styles.actionsRow}>
                <AppButton
                  title={rev.reply ? 'Update reply' : 'Post reply'}
                  icon={<MessageSquare size={14} color={palette.primaryForeground} />}
                  loading={busyKey === key}
                  onPress={() => void saveReply(rev, false)}
                  style={{ flex: 1 }}
                />
                {rev.reply ? (
                  <TouchableOpacity
                    onPress={() => void saveReply(rev, true)}
                    style={[styles.iconBtn, { borderColor: palette.destructive }]}
                  >
                    <Trash2 size={15} color={palette.destructive} />
                  </TouchableOpacity>
                ) : null}
                {!rev.reportedAt ? (
                  <TouchableOpacity
                    onPress={() => setReportingKey(reportingKey === key ? null : key)}
                    style={[styles.iconBtn, { borderColor: palette.border }]}
                  >
                    <Flag size={15} color={palette.mutedForeground} />
                  </TouchableOpacity>
                ) : null}
              </View>

              {reportingKey === key ? (
                <View style={styles.reportChips}>
                  {REVIEW_REPORT_REASONS.map((r) => (
                    <TouchableOpacity
                      key={r}
                      onPress={() => void report(rev, r)}
                      style={[styles.tabChip, { backgroundColor: palette.muted, borderColor: palette.border }]}
                    >
                      <Text style={{ color: palette.destructive, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>Report: {r}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </Card>
          );
        })
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tabChip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 14, paddingVertical: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
});
