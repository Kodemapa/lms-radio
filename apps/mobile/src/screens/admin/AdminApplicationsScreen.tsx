import { type InstructorApplication } from '@obgyn/types';
import { Check, X } from 'lucide-react-native';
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

type AppStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export function AdminApplicationsScreen() {
  const palette = usePalette();
  const [status, setStatus] = useState<AppStatus>('PENDING');
  const [items, setItems] = useState<InstructorApplication[]>([]);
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
        setItems(await adminApi.applications(status));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load applications.');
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

  const decide = async (app: InstructorApplication, approve: boolean) => {
    const note = (notes[app.id] ?? '').trim() || null;
    if (!approve && (!note || note.length < 3)) {
      setError('Please enter a short review note before rejecting an application.');
      return;
    }
    setBusyId(app.id);
    setError(null);
    setNotice(null);
    try {
      if (approve) await adminApi.approveApplication(app.id, note);
      else await adminApi.rejectApplication(app.id, note);
      setNotice(
        approve
          ? `Approved ${app.applicant.displayName} as faculty.`
          : `Rejected ${app.applicant.displayName}'s application.`,
      );
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyId(null);
    }
  };

  if (loading && items.length === 0) return <LoadingView label="Loading applications…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      <View style={styles.tabsRow}>
        {(['PENDING', 'APPROVED', 'REJECTED'] as AppStatus[]).map((s) => {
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
        <EmptyState title={`No ${status.toLowerCase()} applications`} />
      ) : (
        items.map((app) => {
          const extraEntries = Object.entries(app.answers ?? {});
          return (
            <Card key={app.id}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: palette.foreground, fontSize: 16, fontFamily: 'Inter_600SemiBold' }}>
                    {app.applicant.displayName}
                  </Text>
                  <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                    {app.applicant.email ?? app.applicant.phone ?? '—'}
                  </Text>
                </View>
                <Badge
                  label={app.status}
                  tone={
                    app.status === 'APPROVED'
                      ? 'success'
                      : app.status === 'PENDING'
                        ? 'primary'
                        : 'destructive'
                  }
                />
              </View>

              {app.headline ? (
                <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
                  {app.headline}
                </Text>
              ) : null}
              {app.qualifications ? (
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
                  Qualifications: {app.qualifications}
                </Text>
              ) : null}
              {app.experienceYears !== null ? (
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
                  Experience: {app.experienceYears} years
                </Text>
              ) : null}
              {app.registrationNumber ? (
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
                  Reg no.: {app.registrationNumber}
                </Text>
              ) : null}
              {app.bio ? (
                <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 }}>
                  {app.bio}
                </Text>
              ) : null}

              {extraEntries.length > 0 ? (
                <View style={[styles.extraBox, { backgroundColor: palette.muted }]}>
                  {extraEntries.map(([k, v]) => (
                    <Text key={k} style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                      <Text style={{ fontFamily: 'Inter_600SemiBold' }}>{k}: </Text>
                      {String(v)}
                    </Text>
                  ))}
                </View>
              ) : null}

              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                Applied {formatDateTime(app.createdAt)}
              </Text>

              {app.reviewNote ? (
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                  Review note: {app.reviewNote}
                </Text>
              ) : null}

              {app.status === 'PENDING' ? (
                <>
                  <AppInput
                    label="Review note (required to reject)"
                    value={notes[app.id] ?? ''}
                    onChangeText={(txt) => setNotes((prev) => ({ ...prev, [app.id]: txt }))}
                    placeholder="Feedback or onboarding note…"
                    autoCapitalize="sentences"
                  />
                  <View style={styles.actionsRow}>
                    <AppButton
                      title="Approve"
                      icon={<Check size={15} color={palette.primaryForeground} />}
                      loading={busyId === app.id}
                      disabled={busyId !== null}
                      onPress={() => void decide(app, true)}
                      style={{ flex: 1 }}
                    />
                    <AppButton
                      title="Reject"
                      variant="destructive"
                      icon={<X size={15} color={palette.destructiveForeground} />}
                      loading={busyId === app.id}
                      disabled={busyId !== null}
                      onPress={() => void decide(app, false)}
                    />
                  </View>
                </>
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
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  extraBox: { borderRadius: radii.md, padding: 10, gap: 4 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
