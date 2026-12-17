import { CONTACT_STATUSES, type ContactMessage, type ContactStatus } from '@obgyn/types';
import { Check, Mail, RotateCcw, Trash2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { adminApi } from '../../api/admin-endpoints';
import {
  AppButton,
  Badge,
  Banner,
  Card,
  EmptyState,
  LoadingView,
  Screen,
} from '../../components/ui';
import { radii, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

export function AdminMessagesScreen() {
  const palette = usePalette();
  const [status, setStatus] = useState<ContactStatus | undefined>('NEW');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<ContactMessage[]>([]);
  const [newCount, setNewCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        setError(null);
        const res = await adminApi.contactMessages(status, page);
        setItems(res.items);
        setNewCount(res.newCount);
        setTotalPages(Math.max(1, res.totalPages));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load contact messages.');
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

  const toggleHandled = async (msg: ContactMessage) => {
    const next: ContactStatus = msg.status === 'NEW' ? 'HANDLED' : 'NEW';
    setBusyId(msg.id);
    setError(null);
    try {
      await adminApi.setContactStatus(msg.id, next);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update status.');
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = (msg: ContactMessage) => {
    Alert.alert('Delete message?', `Delete enquiry "${msg.subject}" from ${msg.name}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await adminApi.deleteContact(msg.id);
              await load(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Delete failed.');
            }
          })();
        },
      },
    ]);
  };

  const replyViaMail = (msg: ContactMessage) => {
    const subject = encodeURIComponent(`Re: ${msg.subject}`);
    void Linking.openURL(`mailto:${msg.email}?subject=${subject}`).catch(() => {
      setError(`Mail app not available. Reply directly to ${msg.email}.`);
    });
  };

  if (loading && items.length === 0) return <LoadingView label="Loading contact inbox…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      <View style={styles.tabsRow}>
        <TouchableOpacity
          onPress={() => {
            setPage(1);
            setStatus(undefined);
          }}
          style={[
            styles.tabChip,
            {
              backgroundColor: !status ? palette.primary : palette.card,
              borderColor: !status ? palette.primary : palette.border,
            },
          ]}
        >
          <Text style={{ color: !status ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
            ALL
          </Text>
        </TouchableOpacity>
        {CONTACT_STATUSES.map((s) => {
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
              <Text style={{ color: active ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                {s === 'NEW' ? `NEW (${newCount})` : s}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {error ? <Banner message={error} /> : null}

      {items.length === 0 ? (
        <EmptyState title="Inbox is empty" />
      ) : (
        items.map((msg) => (
          <Card key={msg.id} tone={msg.status === 'NEW' ? 'wash' : 'default'}>
            <View style={styles.rowBetween}>
              <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold', flex: 1 }}>
                {msg.subject}
              </Text>
              <Badge label={msg.status} tone={msg.status === 'NEW' ? 'accent' : 'success'} />
            </View>
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
              From {msg.name} ({msg.email}{msg.phone ? ` · ${msg.phone}` : ''})
            </Text>
            <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 }}>{msg.message}</Text>
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
              Received {formatDateTime(msg.createdAt)}
              {msg.handledByName && msg.handledAt
                ? ` · Handled by ${msg.handledByName}`
                : ''}
            </Text>

            <View style={styles.actionsRow}>
              <AppButton
                title="Reply"
                variant="outline"
                icon={<Mail size={14} color={palette.primary} />}
                onPress={() => replyViaMail(msg)}
              />
              <AppButton
                title={msg.status === 'NEW' ? 'Mark handled' : 'Reopen'}
                icon={
                  msg.status === 'NEW' ? (
                    <Check size={14} color={palette.primaryForeground} />
                  ) : (
                    <RotateCcw size={14} color={palette.primaryForeground} />
                  )
                }
                loading={busyId === msg.id}
                onPress={() => void toggleHandled(msg)}
                style={{ flex: 1 }}
              />
              <TouchableOpacity
                onPress={() => confirmDelete(msg)}
                style={[styles.iconBtn, { borderColor: palette.destructive }]}
              >
                <Trash2 size={15} color={palette.destructive} />
              </TouchableOpacity>
            </View>
          </Card>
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
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 4 },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pagerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
});
