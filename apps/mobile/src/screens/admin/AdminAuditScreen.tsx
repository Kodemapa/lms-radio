import {
  ADMIN_EXPORTS,
  EXPORTS_WITH_CONTACTS,
  type AdminAuditEntry,
  type AdminExport,
} from '@obgyn/types';
import { Download, Search } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Share, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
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

export function AdminAuditScreen() {
  const palette = usePalette();
  const [tab, setTab] = useState<'audit' | 'exports'>('audit');

  // Audit filter & list state
  const [actionFilter, setActionFilter] = useState('');
  const [resourceFilter, setResourceFilter] = useState('');
  const [entries, setEntries] = useState<AdminAuditEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // CSV Export state
  const [exportKind, setExportKind] = useState<AdminExport>('courses');
  const [courseOptions, setCourseOptions] = useState<{ id: string; title: string }[]>([]);
  const [courseId, setCourseId] = useState<string | undefined>(undefined);
  const [includeContacts, setIncludeContacts] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAudit = useCallback(
    async (cursor?: string, isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        setError(null);
        const page = await adminApi.audit({
          action: actionFilter.trim() || undefined,
          resource: resourceFilter.trim() || undefined,
          cursor,
          limit: 30,
        });
        setEntries((prev) => (cursor ? [...prev, ...page.items] : page.items));
        setNextCursor(page.nextCursor);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load audit log.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [actionFilter, resourceFilter],
  );

  useEffect(() => {
    void loadAudit(undefined, false);
    void adminApi
      .exportCourseOptions()
      .then(setCourseOptions)
      .catch(() => undefined);
  }, [loadAudit]);

  const exportCsv = async (mode: 'report' | 'audit') => {
    setExporting(true);
    setError(null);
    setNotice(null);
    try {
      const csv =
        mode === 'audit'
          ? await adminApi.downloadAuditCsv({
              action: actionFilter.trim() || undefined,
              resource: resourceFilter.trim() || undefined,
            })
          : await adminApi.downloadExportCsv(exportKind, {
              courseId,
              includeContacts,
            });
      await Share.share({
        title: mode === 'audit' ? 'audit-log.csv' : `${exportKind}.csv`,
        message: csv,
      });
      setNotice('CSV generated and opened for export.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed.');
    } finally {
      setExporting(false);
    }
  };

  if (loading && entries.length === 0) return <LoadingView label="Loading audit log…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void loadAudit(undefined, true)}>
      <View style={styles.tabsRow}>
        <TouchableOpacity
          onPress={() => setTab('audit')}
          style={[
            styles.tabChip,
            {
              backgroundColor: tab === 'audit' ? palette.primary : palette.card,
              borderColor: tab === 'audit' ? palette.primary : palette.border,
            },
          ]}
        >
          <Text style={{ color: tab === 'audit' ? palette.primaryForeground : palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
            Audit Log
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTab('exports')}
          style={[
            styles.tabChip,
            {
              backgroundColor: tab === 'exports' ? palette.primary : palette.card,
              borderColor: tab === 'exports' ? palette.primary : palette.border,
            },
          ]}
        >
          <Text style={{ color: tab === 'exports' ? palette.primaryForeground : palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
            CSV Exports
          </Text>
        </TouchableOpacity>
      </View>

      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      {tab === 'audit' ? (
        <>
          <Card>
            <AppInput
              label="Action prefix (e.g. admin.)"
              value={actionFilter}
              onChangeText={setActionFilter}
            />
            <AppInput
              label="Resource (e.g. user, course)"
              value={resourceFilter}
              onChangeText={setResourceFilter}
            />
            <View style={styles.actionsRow}>
              <AppButton
                title="Apply filters"
                icon={<Search size={14} color={palette.primaryForeground} />}
                onPress={() => void loadAudit(undefined, true)}
                style={{ flex: 1 }}
              />
              <AppButton
                title="Export CSV"
                variant="outline"
                icon={<Download size={14} color={palette.primary} />}
                loading={exporting}
                onPress={() => void exportCsv('audit')}
              />
            </View>
          </Card>

          {entries.length === 0 ? (
            <EmptyState title="No audit log entries match your filter" />
          ) : (
            entries.map((entry) => (
              <Card key={entry.id}>
                <View style={styles.rowBetween}>
                  <Badge label={entry.action} tone="primary" />
                  <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                    {formatDateTime(entry.createdAt)}
                  </Text>
                </View>
                <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
                  {entry.resource}
                  {entry.resourceId ? ` · ${entry.resourceId}` : ''}
                </Text>
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                  Actor: {entry.actorName ?? entry.actorId ?? 'System'}
                  {entry.ip ? ` · IP ${entry.ip}` : ''}
                </Text>
              </Card>
            ))
          )}

          {nextCursor ? (
            <AppButton
              title="Load older entries"
              variant="outline"
              onPress={() => void loadAudit(nextCursor, false)}
            />
          ) : null}
        </>
      ) : (
        <Card>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Download CSV export</Text>
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
            Every download is audit-logged.
          </Text>

          <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>Dataset</Text>
          <View style={styles.wrapChips}>
            {ADMIN_EXPORTS.map((kind) => {
              const active = exportKind === kind;
              return (
                <TouchableOpacity
                  key={kind}
                  onPress={() => setExportKind(kind)}
                  style={[
                    styles.tabChip,
                    {
                      backgroundColor: active ? palette.primary : palette.muted,
                      borderColor: active ? palette.primary : palette.border,
                    },
                  ]}
                >
                  <Text style={{ color: active ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                    {kind}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {courseOptions.length > 0 ? (
            <>
              <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
                Course filter (optional)
              </Text>
              <View style={styles.wrapChips}>
                <TouchableOpacity
                  onPress={() => setCourseId(undefined)}
                  style={[
                    styles.tabChip,
                    {
                      backgroundColor: !courseId ? palette.primary : palette.muted,
                      borderColor: !courseId ? palette.primary : palette.border,
                    },
                  ]}
                >
                  <Text style={{ color: !courseId ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                    All courses
                  </Text>
                </TouchableOpacity>
                {courseOptions.map((c) => {
                  const active = courseId === c.id;
                  return (
                    <TouchableOpacity
                      key={c.id}
                      onPress={() => setCourseId(active ? undefined : c.id)}
                      style={[
                        styles.tabChip,
                        {
                          backgroundColor: active ? palette.primary : palette.muted,
                          borderColor: active ? palette.primary : palette.border,
                        },
                      ]}
                    >
                      <Text style={{ color: active ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                        {c.title}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          ) : null}

          {EXPORTS_WITH_CONTACTS.includes(exportKind) ? (
            <View style={styles.switchRow}>
              <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, flex: 1 }}>
                Include unmasked email & mobile
              </Text>
              <Switch value={includeContacts} onValueChange={setIncludeContacts} />
            </View>
          ) : null}

          <AppButton
            title={`Download ${exportKind} CSV`}
            icon={<Download size={15} color={palette.primaryForeground} />}
            loading={exporting}
            onPress={() => void exportCsv('report')}
          />
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabsRow: { flexDirection: 'row', gap: 8 },
  wrapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tabChip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 14, paddingVertical: 8 },
  sectionTitle: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
});
