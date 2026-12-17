import { ROLES, type AdminUserDetail, type Role } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { ShieldAlert, Trash2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { adminApi } from '../../api/admin-endpoints';
import {
  AppButton,
  AppInput,
  Badge,
  Banner,
  Card,
  LoadingView,
  Screen,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { type AppStackParamList } from '../../navigation/types';
import { radii, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

type Props = NativeStackScreenProps<AppStackParamList, 'AdminUserDetail'>;

export function AdminUserDetailScreen({ route, navigation }: Props) {
  const { id, name } = route.params;
  const palette = usePalette();
  const { user: currentAdmin } = useAuth();
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [selectedRole, setSelectedRole] = useState<Role>('LEARNER');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      if (name) navigation.setOptions({ title: name });
      const res = await adminApi.userDetail(id);
      setDetail(res);
      setSelectedRole(res.user.role);
      navigation.setOptions({ title: res.user.displayName });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load user profile.');
    } finally {
      setLoading(false);
    }
  }, [id, name, navigation]);

  useEffect(() => {
    void load();
  }, [load]);

  const validateReason = () => {
    if (reason.trim().length < 3) {
      setError('Enter an audit reason (at least 3 characters) before making a change.');
      return null;
    }
    return reason.trim();
  };

  const applyRoleChange = async () => {
    const clean = validateReason();
    if (!clean || !detail) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await adminApi.changeUserRole(detail.user.id, selectedRole, clean);
      setReason('');
      setNotice(`Role updated to ${selectedRole}. Sessions were revoked.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update role.');
    } finally {
      setBusy(false);
    }
  };

  const toggleBlock = async () => {
    const clean = validateReason();
    if (!clean || !detail) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (detail.user.blockedAt) {
        await adminApi.unblockUser(detail.user.id, clean);
        setNotice('User unblocked.');
      } else {
        await adminApi.blockUser(detail.user.id, clean);
        setNotice('User blocked and sessions revoked.');
      }
      setReason('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = () => {
    const clean = validateReason();
    if (!clean || !detail) return;
    Alert.alert(
      'Soft-delete account?',
      `Erase personal data and deactivate ${detail.user.displayName}? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusy(true);
              setError(null);
              try {
                await adminApi.deleteUser(detail.user.id, clean);
                setReason('');
                await load();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Delete failed.');
              } finally {
                setBusy(false);
              }
            })();
          },
        },
      ],
    );
  };

  if (loading || !detail) return <LoadingView label="Loading user profile…" />;

  const u = detail.user;
  const isSelf = currentAdmin?.id === u.id;
  const isDeleted = Boolean(u.deletedAt);

  return (
    <Screen refreshing={false} onRefresh={() => void load()}>
      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      <Card tone="wash">
        <Text style={{ color: palette.foreground, fontSize: 19, fontFamily: 'Inter_700Bold' }}>{u.displayName}</Text>
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
          {u.email ?? 'No email'} · {u.phone ?? 'No phone'}
        </Text>
        {u.headline ? (
          <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>{u.headline}</Text>
        ) : null}
        <View style={styles.badgesRow}>
          <Badge label={u.role} tone="primary" />
          <Badge
            label={isDeleted ? 'DELETED' : u.blockedAt ? 'BLOCKED' : 'ACTIVE'}
            tone={isDeleted || u.blockedAt ? 'destructive' : 'success'}
          />
          {u.learnerType ? <Badge label={u.learnerType} /> : null}
        </View>
        {u.blockedReason ? (
          <Text style={{ color: palette.destructive, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
            Block reason: {u.blockedReason}
          </Text>
        ) : null}
      </Card>

      {!isDeleted && !isSelf ? (
        <Card>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Admin actions</Text>
          <AppInput
            label="Audit reason (required for every action) *"
            value={reason}
            onChangeText={setReason}
            placeholder="e.g. Approved faculty onboarding / Policy violation"
            autoCapitalize="sentences"
          />

          <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>Role</Text>
          <View style={styles.roleRow}>
            {ROLES.map((r) => {
              const active = selectedRole === r;
              return (
                <TouchableOpacity
                  key={r}
                  onPress={() => setSelectedRole(r)}
                  style={[
                    styles.roleChip,
                    {
                      backgroundColor: active ? palette.primary : palette.muted,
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
                    {r}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <AppButton
            title={`Save role (${selectedRole})`}
            disabled={selectedRole === u.role || busy}
            loading={busy}
            onPress={applyRoleChange}
          />

          <View style={styles.dangerActions}>
            <AppButton
              title={u.blockedAt ? 'Unblock user' : 'Block user'}
              variant={u.blockedAt ? 'secondary' : 'outline'}
              icon={<ShieldAlert size={15} color={palette.primary} />}
              disabled={busy}
              onPress={toggleBlock}
              style={{ flex: 1 }}
            />
            <AppButton
              title="Delete user"
              variant="destructive"
              icon={<Trash2 size={15} color={palette.destructiveForeground} />}
              disabled={busy}
              onPress={confirmDelete}
            />
          </View>
        </Card>
      ) : null}

      {detail.teaching ? (
        <Card>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Teaching summary</Text>
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
            {detail.teaching.totals.courses} courses ({detail.teaching.totals.published} published) ·{' '}
            {detail.teaching.totals.students} students · {detail.teaching.totals.pendingGrading} pending grading
          </Text>
          {detail.teaching.courses.map((c) => (
            <View key={c.id} style={[styles.subRow, { borderTopColor: palette.border }]}>
              <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>{c.title}</Text>
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                {c.status} · {c.role} · {c.students} students
              </Text>
            </View>
          ))}
        </Card>
      ) : null}

      <Card>
        <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
          Enrolments ({detail.enrollments.length})
        </Text>
        {detail.enrollments.length === 0 ? (
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>No enrolments.</Text>
        ) : (
          detail.enrollments.map((e) => (
            <View key={e.courseId} style={[styles.subRow, { borderTopColor: palette.border }]}>
              <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
                {e.courseTitle}
              </Text>
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                {e.progress.completed}/{e.progress.total} lessons · Enrolled {formatDateTime(e.enrolledAt)}
              </Text>
            </View>
          ))
        )}
      </Card>

      {detail.roleHistory.length > 0 ? (
        <Card>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Role history</Text>
          {detail.roleHistory.map((h, i) => (
            <View key={i} style={[styles.subRow, { borderTopColor: palette.border }]}>
              <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
                {h.kind}: {h.from ?? '—'} → {h.to ?? h.status ?? '—'}
              </Text>
              {h.note ? <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>{h.note}</Text> : null}
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>{formatDateTime(h.at)}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      <Card>
        <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
          Active & past devices ({detail.devices.length})
        </Text>
        {detail.devices.map((d) => (
          <View key={d.id} style={[styles.subRow, { borderTopColor: palette.border }]}>
            <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
              {d.label ?? d.id}
            </Text>
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
              Last seen {formatDateTime(d.lastSeenAt)} {d.revokedAt ? '· Revoked' : ''}
            </Text>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  sectionTitle: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  roleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  roleChip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 14, paddingVertical: 8 },
  dangerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  subRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, gap: 2 },
});
