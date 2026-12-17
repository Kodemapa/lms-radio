import {
  ADMIN_USER_STATUSES,
  AdminCreateInstructorSchema,
  ROLES,
  type AdminUserListItem,
  type AdminUserStatus,
  type Role,
} from '@obgyn/types';
import { useFocusEffect } from '@react-navigation/native';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { ChevronRight, Search, UserPlus, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { adminApi } from '../../api/admin-endpoints';
import { AppScrollView } from '../../components/AppScrollView';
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
import { radii, usePalette } from '../../theme/tokens';

type Props = NativeStackScreenProps<AppStackParamList, 'AdminUsers'>;

export function AdminUsersScreen({ navigation }: Props) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [role, setRole] = useState<Role | undefined>(undefined);
  const [status, setStatus] = useState<AdminUserStatus>('ACTIVE');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AdminUserListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add Instructor modal state
  const [addOpen, setAddOpen] = useState(false);
  const [instName, setInstName] = useState('');
  const [instEmail, setInstEmail] = useState('');
  const [instPhone, setInstPhone] = useState('');
  const [instHeadline, setInstHeadline] = useState('');
  const [instPassword, setInstPassword] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setDebounced(search.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        setError(null);
        const res = await adminApi.users({
          q: debounced || undefined,
          role,
          status,
          page,
          pageSize: 10,
        });
        setItems(res.items);
        setTotal(res.total);
        setTotalPages(Math.max(1, res.totalPages));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load users.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [debounced, page, role, status],
  );

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load]),
  );

  const resetCreateForm = () => {
    setInstName('');
    setInstEmail('');
    setInstPhone('');
    setInstHeadline('');
    setInstPassword('');
    setAddError(null);
  };

  const handleCreateInstructor = async () => {
    setAddError(null);
    const digits = instPhone.replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(digits)) {
      setAddError('Enter a valid 10-digit Indian mobile number after +91.');
      return;
    }

    const parsed = AdminCreateInstructorSchema.safeParse({
      displayName: instName.trim(),
      email: instEmail.trim().toLowerCase(),
      phone: `+91${digits}`,
      headline: instHeadline.trim() || undefined,
      password: instPassword,
    });
    if (!parsed.success) {
      setAddError(parsed.error.issues[0]?.message ?? 'Please check the instructor details.');
      return;
    }

    setCreating(true);
    try {
      await adminApi.createInstructor(parsed.data);
      setAddOpen(false);
      resetCreateForm();
      setNotice(`Instructor account created for ${parsed.data.displayName}.`);
      setPage(1);
      await load(true);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Unable to create instructor.');
    } finally {
      setCreating(false);
    }
  };

  if (loading && items.length === 0) return <LoadingView label="Loading users…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      <View style={styles.topRow}>
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
          {total} {total === 1 ? 'user' : 'users'}
        </Text>
        <AppButton
          title="Add instructor"
          icon={<UserPlus size={16} color={palette.primaryForeground} />}
          onPress={() => {
            resetCreateForm();
            setAddOpen(true);
          }}
        />
      </View>

      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      <View style={[styles.searchBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <Search size={17} color={palette.mutedForeground} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search name, email or mobile…"
          placeholderTextColor={palette.mutedForeground}
          style={[styles.searchInput, { color: palette.foreground }]}
        />
        {search.length > 0 ? (
          <TouchableOpacity onPress={() => setSearch('')} hitSlop={8}>
            <X size={16} color={palette.mutedForeground} />
          </TouchableOpacity>
        ) : null}
      </View>

      <AppScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsScroll}
        contentContainerStyle={styles.chipsRow}
      >
        <Chip
          label="All roles"
          active={!role}
          onPress={() => {
            setPage(1);
            setRole(undefined);
          }}
        />
        {ROLES.map((r) => (
          <Chip
            key={r}
            label={r}
            active={role === r}
            onPress={() => {
              setPage(1);
              setRole(role === r ? undefined : r);
            }}
          />
        ))}
      </AppScrollView>

      <AppScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsScroll}
        contentContainerStyle={styles.chipsRow}
      >
        {ADMIN_USER_STATUSES.map((s) => (
          <Chip
            key={s}
            label={`Status: ${s}`}
            active={status === s}
            onPress={() => {
              setPage(1);
              setStatus(s);
            }}
          />
        ))}
      </AppScrollView>

      {items.length === 0 ? (
        <EmptyState title="No users match your filters" />
      ) : (
        items.map((u) => (
          <TouchableOpacity
            key={u.id}
            activeOpacity={0.85}
            onPress={() => navigation.navigate('AdminUserDetail', { id: u.id, name: u.displayName })}
          >
            <Card>
              <View style={styles.userRow}>
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>
                    {u.displayName}
                  </Text>
                  <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                    {u.email ?? u.phone ?? '—'}
                  </Text>
                  <View style={styles.badgesRow}>
                    <Badge
                      label={u.role}
                      tone={u.role === 'ADMIN' ? 'accent' : u.role === 'FACULTY' ? 'primary' : 'neutral'}
                    />
                    <Badge
                      label={u.status}
                      tone={u.status === 'ACTIVE' ? 'success' : 'destructive'}
                    />
                  </View>
                </View>
                <ChevronRight size={18} color={palette.mutedForeground} />
              </View>
            </Card>
          </TouchableOpacity>
        ))
      )}

      {totalPages > 1 ? (
        <View style={styles.pagerRow}>
          <AppButton
            title="Prev"
            variant="outline"
            disabled={page <= 1}
            onPress={() => setPage((p) => Math.max(1, p - 1))}
          />
          <Text style={{ color: palette.mutedForeground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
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

      <Modal visible={addOpen} animationType="slide" onRequestClose={() => setAddOpen(false)}>
        <View
          style={[
            styles.modalRoot,
            {
              backgroundColor: palette.background,
              paddingTop: insets.top + 8,
              paddingBottom: insets.bottom + 8,
            },
          ]}
        >
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>Add instructor</Text>
            <TouchableOpacity onPress={() => setAddOpen(false)} style={{ padding: 8 }}>
              <X size={20} color={palette.foreground} />
            </TouchableOpacity>
          </View>
          <AppScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 }}>
              Creates a verified FACULTY account with a temporary password to share privately.
            </Text>
            {addError ? <Banner message={addError} /> : null}
            <AppInput
              label="Full name *"
              value={instName}
              onChangeText={setInstName}
              placeholder="Dr. Priya Sharma"
              autoCapitalize="words"
            />
            <AppInput
              label="Email *"
              value={instEmail}
              onChangeText={setInstEmail}
              placeholder="priya@example.com"
              keyboardType="email-address"
            />
            <AppInput
              label="Mobile (+91 · 10 digits) *"
              value={instPhone}
              onChangeText={setInstPhone}
              placeholder="9876543210"
              keyboardType="phone-pad"
            />
            <AppInput
              label="Clinical headline (optional)"
              value={instHeadline}
              onChangeText={setInstHeadline}
              placeholder="Lead Fetal Medicine Consultant"
              autoCapitalize="sentences"
            />
            <AppInput
              label="Temporary password *"
              value={instPassword}
              onChangeText={setInstPassword}
              secureTextEntry
              helper="At least 8 characters"
            />
            <AppButton
              title="Create instructor account"
              loading={creating}
              onPress={handleCreateInstructor}
            />
          </AppScrollView>
        </View>
      </Modal>
    </Screen>
  );
}

function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const palette = usePalette();
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[
        styles.chip,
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
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  searchInput: { flex: 1, minWidth: 0, fontFamily: 'Inter_400Regular', fontSize: 14, paddingVertical: 4 },
  chipsScroll: { flexGrow: 0, flexShrink: 0 },
  chipsRow: { gap: 8, paddingVertical: 2 },
  chip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 12, paddingVertical: 7 },
  userRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  pagerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  modalRoot: { flex: 1 },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: { fontSize: 18, fontFamily: 'Inter_700Bold' },
  modalBody: { padding: 16, gap: 14, paddingBottom: 40 },
});
