import { SUBMISSION_STATUSES, type InstructorSubmission, type SubmissionStatus } from '@obgyn/types';
import { Check, ExternalLink, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { mediaApi } from '../../api/endpoints';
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

export function InstructorSubmissionsScreen() {
  const palette = usePalette();
  const [status, setStatus] = useState<SubmissionStatus>('SUBMITTED');
  const [items, setItems] = useState<InstructorSubmission[]>([]);
  const [feedbacks, setFeedbacks] = useState<Record<string, string>>({});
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
        setItems(await instructorApi.submissions(status));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load submissions.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [status],
  );

  useEffect(() => {
    setLoading(true);
    void load(false);
  }, [load]);

  const openAttachment = async (assetId: string) => {
    try {
      const signed = await mediaApi.signedUrl(assetId);
      await Linking.openURL(signed.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open attachment.');
    }
  };

  const review = async (sub: InstructorSubmission, approve: boolean) => {
    const feedback = (feedbacks[sub.id] ?? '').trim() || null;
    if (!approve && (!feedback || feedback.length < 3)) {
      setError('Please enter feedback explaining what needs revising before rejecting.');
      return;
    }
    setBusyId(sub.id);
    setError(null);
    setNotice(null);
    try {
      await instructorApi.reviewSubmission(sub.id, { approve, feedback });
      setNotice(approve ? `Approved ${sub.learner.displayName}'s submission.` : `Returned submission with feedback.`);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save grade.');
    } finally {
      setBusyId(null);
    }
  };

  if (loading && items.length === 0) return <LoadingView label="Loading submissions…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      <View style={styles.tabsRow}>
        {SUBMISSION_STATUSES.map((s) => {
          const active = status === s;
          return (
            <TouchableOpacity
              key={s}
              onPress={() => setStatus(s)}
              style={[
                styles.tabChip,
                {
                  backgroundColor: active ? palette.primary : palette.card,
                  borderColor: active ? palette.primary : palette.border,
                },
              ]}
            >
              <Text style={{ color: active ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                {s}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      {items.length === 0 ? (
        <EmptyState title={`No ${status.toLowerCase()} submissions`} />
      ) : (
        items.map((sub) => (
          <Card key={sub.id}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>
                  {sub.learner.displayName}
                </Text>
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                  {sub.course.title} — {sub.lesson.title}
                </Text>
              </View>
              <Badge
                label={sub.status}
                tone={
                  sub.status === 'APPROVED'
                    ? 'success'
                    : sub.status === 'REJECTED'
                      ? 'destructive'
                      : 'primary'
                }
              />
            </View>

            {sub.text ? (
              <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 }}>{sub.text}</Text>
            ) : null}

            {sub.fileAssetId ? (
              <AppButton
                title={`Open attachment (${sub.fileName ?? 'File'})`}
                variant="outline"
                icon={<ExternalLink size={14} color={palette.primary} />}
                onPress={() => void openAttachment(sub.fileAssetId!)}
              />
            ) : null}

            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
              Updated {formatDateTime(sub.updatedAt)}
            </Text>

            {sub.feedback ? (
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                Feedback: {sub.feedback}
              </Text>
            ) : null}

            {sub.status === 'SUBMITTED' ? (
              <>
                <AppInput
                  label="Feedback (required if rejecting)"
                  value={feedbacks[sub.id] ?? ''}
                  onChangeText={(txt) => setFeedbacks((prev) => ({ ...prev, [sub.id]: txt }))}
                  multiline
                  autoCapitalize="sentences"
                />
                <View style={styles.actionsRow}>
                  <AppButton
                    title="Approve"
                    icon={<Check size={14} color={palette.primaryForeground} />}
                    loading={busyId === sub.id}
                    onPress={() => void review(sub, true)}
                    style={{ flex: 1 }}
                  />
                  <AppButton
                    title="Request revision"
                    variant="destructive"
                    icon={<X size={14} color={palette.destructiveForeground} />}
                    loading={busyId === sub.id}
                    onPress={() => void review(sub, false)}
                  />
                </View>
              </>
            ) : null}
          </Card>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tabChip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 14, paddingVertical: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
