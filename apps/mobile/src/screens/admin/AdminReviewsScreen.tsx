import { ADMIN_REVIEW_STATUSES, type AdminReview } from '@obgyn/types';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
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
import { radii, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

type ReviewFilter = (typeof ADMIN_REVIEW_STATUSES)[number];

export function AdminReviewsScreen() {
  const palette = usePalette();
  const [status, setStatus] = useState<ReviewFilter>('REPORTED');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AdminReview[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [reasons, setReasons] = useState<Record<string, string>>({});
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
        const res = await adminApi.reviews(status, page);
        setItems(res.items);
        setTotalPages(Math.max(1, res.totalPages));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load reviews.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [page, status],
  );

  useEffect(() => {
    setLoading(true);
    void load(false);
  }, [load]);

  const decide = async (rev: AdminReview, decision: 'hide' | 'restore' | 'dismiss') => {
    const key = `${rev.courseId}:${rev.userId}`;
    const reason = (reasons[key] ?? '').trim();
    if (reason.length < 3) {
      setError('Enter a moderation reason (at least 3 characters).');
      return;
    }
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      await adminApi.decideReview(rev.courseId, rev.userId, decision, reason);
      setNotice(`Moderation action "${decision}" applied.`);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Moderation failed.');
    } finally {
      setBusyKey(null);
    }
  };

  if (loading && items.length === 0) return <LoadingView label="Loading reviews…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      <View style={styles.tabsRow}>
        {ADMIN_REVIEW_STATUSES.map((s) => {
          const active = status === s;
          return (
            <TouchableOpacity
              key={s}
              onPress={() => {
                setPage(1);
                setStatus(s);
              }}
              style={[
                styles.tabChip,
                {
                  backgroundColor: active ? palette.primary : palette.card,
                  borderColor: active ? palette.primary : palette.border,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? palette.primaryForeground : palette.foreground,
                  fontSize: 12,
                  fontFamily: 'Inter_600SemiBold',
                }}
              >
                {s}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      {items.length === 0 ? (
        <EmptyState title={`No ${status.toLowerCase()} reviews`} />
      ) : (
        items.map((rev) => {
          const key = `${rev.courseId}:${rev.userId}`;
          const isHidden = Boolean(rev.hiddenAt);
          return (
            <Card key={key}>
              <View style={styles.rowBetween}>
                <Text style={{ color: palette.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 15, flex: 1 }}>
                  {rev.courseTitle}
                </Text>
                <Badge
                  label={isHidden ? 'HIDDEN' : rev.reportedAt ? 'REPORTED' : 'VISIBLE'}
                  tone={isHidden ? 'destructive' : rev.reportedAt ? 'accent' : 'success'}
                />
              </View>
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                By {rev.authorName} · {'★'.repeat(rev.rating)} · {formatDateTime(rev.createdAt)}
              </Text>
              {rev.comment ? (
                <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 }}>
                  {rev.comment}
                </Text>
              ) : null}
              {rev.reportReason ? (
                <Banner tone="destructive" message={`Report (${rev.reportedByName ?? 'User'}): ${rev.reportReason}`} />
              ) : null}

              <AppInput
                label="Audit reason *"
                value={reasons[key] ?? ''}
                onChangeText={(txt) => setReasons((prev) => ({ ...prev, [key]: txt }))}
                placeholder="Reason for hiding, restoring or dismissing…"
                autoCapitalize="sentences"
              />

              <View style={styles.actionsRow}>
                {!isHidden ? (
                  <AppButton
                    title="Hide"
                    variant="destructive"
                    loading={busyKey === key}
                    disabled={busyKey !== null}
                    onPress={() => void decide(rev, 'hide')}
                    style={{ flex: 1 }}
                  />
                ) : (
                  <AppButton
                    title="Restore"
                    loading={busyKey === key}
                    disabled={busyKey !== null}
                    onPress={() => void decide(rev, 'restore')}
                    style={{ flex: 1 }}
                  />
                )}
                {rev.reportedAt ? (
                  <AppButton
                    title="Dismiss report"
                    variant="outline"
                    loading={busyKey === key}
                    disabled={busyKey !== null}
                    onPress={() => void decide(rev, 'dismiss')}
                    style={{ flex: 1 }}
                  />
                ) : null}
              </View>
            </Card>
          );
        })
      )}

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
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tabChip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 14, paddingVertical: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pagerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
});
