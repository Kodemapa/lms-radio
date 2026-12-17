import { DRM_PACKAGE_STATUSES, type AdminDrmList, type DrmPackageStatus } from '@obgyn/types';
import { RefreshCw } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { adminApi } from '../../api/admin-endpoints';
import { AppScrollView } from '../../components/AppScrollView';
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

export function AdminMediaScreen() {
  const palette = usePalette();
  const [status, setStatus] = useState<DrmPackageStatus | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminDrmList | null>(null);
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
        setData(await adminApi.drmMedia(status, page));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load DRM queue.');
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

  const retry = async (assetId: string, force: boolean) => {
    setBusyId(assetId);
    setError(null);
    setNotice(null);
    try {
      await adminApi.retryDrm(assetId, force);
      setNotice(force ? 'Re-packaging queued.' : 'Retry queued.');
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to queue retry.');
    } finally {
      setBusyId(null);
    }
  };

  if (loading && !data) return <LoadingView label="Loading DRM packaging…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      {data && !data.enabled ? (
        <Banner
          tone="primary"
          message="DRM_PROVIDER=none — videos currently stream without encrypted DRM packaging."
        />
      ) : null}

      <AppScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsScroll}
        contentContainerStyle={styles.chipsRow}
      >
        <TouchableOpacity
          onPress={() => {
            setPage(1);
            setStatus(undefined);
          }}
          style={[
            styles.chip,
            {
              backgroundColor: !status ? palette.primary : palette.card,
              borderColor: !status ? palette.primary : palette.border,
            },
          ]}
        >
          <Text style={{ color: !status ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
            All
          </Text>
        </TouchableOpacity>
        {DRM_PACKAGE_STATUSES.map((s) => {
          const active = status === s;
          const cnt = data?.counts[s] ?? 0;
          return (
            <TouchableOpacity
              key={s}
              onPress={() => {
                setPage(1);
                setStatus(active ? undefined : s);
              }}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? palette.primary : palette.card,
                  borderColor: active ? palette.primary : palette.border,
                },
              ]}
            >
              <Text style={{ color: active ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                {s} ({cnt})
              </Text>
            </TouchableOpacity>
          );
        })}
      </AppScrollView>

      {!data || data.items.length === 0 ? (
        <EmptyState title="No video assets match this filter" />
      ) : (
        data.items.map((item) => (
          <Card key={item.assetId}>
            <View style={styles.rowBetween}>
              <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold', flex: 1 }}>
                {item.originalName ?? item.assetId}
              </Text>
              <Badge
                label={item.status}
                tone={
                  item.status === 'READY'
                    ? 'success'
                    : item.status === 'FAILED'
                      ? 'destructive'
                      : 'primary'
                }
              />
            </View>
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
              Owner: {item.ownerName ?? '—'} · Attempts: {item.attempts} · Updated {formatDateTime(item.updatedAt)}
            </Text>
            {item.lessons.map((l) => (
              <Text key={l.id} style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                • {l.courseTitle} — {l.title}
              </Text>
            ))}
            {item.error ? <Banner tone="destructive" message={item.error} /> : null}
            {item.status === 'FAILED' || item.status === 'READY' ? (
              <AppButton
                title={item.status === 'FAILED' ? 'Retry packaging' : 'Force re-package'}
                variant={item.status === 'FAILED' ? 'primary' : 'outline'}
                icon={
                  <RefreshCw
                    size={14}
                    color={item.status === 'FAILED' ? palette.primaryForeground : palette.primary}
                  />
                }
                loading={busyId === item.assetId}
                onPress={() => void retry(item.assetId, item.status === 'READY')}
              />
            ) : null}
          </Card>
        ))
      )}

      {data && data.totalPages > 1 ? (
        <View style={styles.pagerRow}>
          <AppButton
            title="Prev"
            variant="outline"
            disabled={page <= 1}
            onPress={() => setPage((p) => Math.max(1, p - 1))}
          />
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
            Page {page} of {data.totalPages}
          </Text>
          <AppButton
            title="Next"
            variant="outline"
            disabled={page >= data.totalPages}
            onPress={() => setPage((p) => Math.min(data.totalPages, p + 1))}
          />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chipsScroll: { flexGrow: 0, flexShrink: 0 },
  chipsRow: { gap: 8, paddingVertical: 2 },
  chip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 12, paddingVertical: 7 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  pagerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
});
