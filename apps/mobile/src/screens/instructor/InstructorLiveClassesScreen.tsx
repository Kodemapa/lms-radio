import {
  LIVE_REGISTRATION_MODES,
  LiveClassInputSchema,
  type InstructorCourseRow,
  type LiveAttendanceReport,
  type LiveClassSummary,
  type LiveRegistrationMode,
  type LiveRegistrationsReport,
} from '@obgyn/types';
import { useFocusEffect } from '@react-navigation/native';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { Download, Play, Plus, Radio, Square, Users, X } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { Alert, Modal, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { instructorApi } from '../../api/instructor-endpoints';
import { AppScrollView } from '../../components/AppScrollView';
import {
  AppBackdrop,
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
import { formatDateTime } from '../../utils/format';

type Props = NativeStackScreenProps<AppStackParamList, 'InstructorLiveClasses'>;

export function InstructorLiveClassesScreen({ navigation }: Props) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [classes, setClasses] = useState<LiveClassSummary[]>([]);
  const [courses, setCourses] = useState<InstructorCourseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Schedule modal
  const [modal, setModal] = useState(false);
  const [courseId, setCourseId] = useState('');
  const [title, setTitle] = useState('');
  /** The Zoom meeting/webinar link, created in Zoom first (the LMS only reads it). */
  const [zoomLink, setZoomLink] = useState('');
  const [desc, setDesc] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [durationMin, setDurationMin] = useState('60');
  const [completionPct, setCompletionPct] = useState('75');
  const [regMode, setRegMode] = useState<LiveRegistrationMode>('OFF');
  const [capacity, setCapacity] = useState('');
  const [saving, setSaving] = useState(false);

  // Attendance / Registrations report modal
  const [attReport, setAttReport] = useState<LiveAttendanceReport | null>(null);
  const [regReport, setRegReport] = useState<LiveRegistrationsReport | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      const [cls, crs] = await Promise.all([
        instructorApi.liveClasses(),
        instructorApi.courses(),
      ]);
      setClasses(cls.items);
      setCourses(crs);
      if (crs[0]) setCourseId((prev) => prev || crs[0]!.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load live classes.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load]),
  );

  const openSchedule = () => {
    const inOneHour = new Date(Date.now() + 60 * 60 * 1000);
    inOneHour.setSeconds(0, 0);
    setTitle('');
    setZoomLink('');
    setDesc('');
    setStartsAt(inOneHour.toISOString());
    setDurationMin('60');
    setCompletionPct('75');
    setRegMode('OFF');
    setCapacity('');
    setModal(true);
  };

  const schedule = async () => {
    setError(null);
    if (!courseId) {
      setError('Select a course first.');
      return;
    }
    const iso = new Date(startsAt.trim());
    if (Number.isNaN(iso.getTime())) {
      setError('Enter a valid ISO date/time (e.g. 2026-12-20T15:00:00Z).');
      return;
    }
    const parsed = LiveClassInputSchema.safeParse({
      title: title.trim(),
      description: desc.trim() || null,
      zoomLink: zoomLink.trim() || undefined,
      startsAt: iso.toISOString(),
      durationMin: Number(durationMin) || 60,
      completionPercent: Number(completionPct) || 75,
      registrationMode: regMode,
      registrationCapacity: capacity.trim() === '' ? null : Number(capacity) || 100,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid class details.');
      return;
    }
    setSaving(true);
    try {
      await instructorApi.createLiveClass(courseId, parsed.data);
      setModal(false);
      setNotice('Live class scheduled.');
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to schedule class.');
    } finally {
      setSaving(false);
    }
  };

  const startClass = async (c: LiveClassSummary) => {
    setBusyId(c.id);
    setError(null);
    try {
      await instructorApi.startLiveClass(c.id);
      await load(true);
      navigation.navigate('LiveClassroom', { liveClassId: c.id, title: c.title });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start class.');
    } finally {
      setBusyId(null);
    }
  };

  const endClass = (c: LiveClassSummary) => {
    Alert.alert('End live class?', `End "${c.title}" and settle learner attendance?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'End class',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setBusyId(c.id);
            try {
              await instructorApi.endLiveClass(c.id);
              await load(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Unable to end class.');
            } finally {
              setBusyId(null);
            }
          })();
        },
      },
    ]);
  };

  const cancelClass = (c: LiveClassSummary) => {
    Alert.alert('Cancel class?', `Cancel "${c.title}" and notify enrolled learners?`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Cancel class',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setBusyId(c.id);
            try {
              await instructorApi.cancelLiveClass(c.id, 'Rescheduled by faculty');
              await load(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Unable to cancel.');
            } finally {
              setBusyId(null);
            }
          })();
        },
      },
    ]);
  };

  const exportCsv = async (mode: 'attendance' | 'registrations', id: string) => {
    try {
      const csv =
        mode === 'attendance'
          ? await instructorApi.liveAttendanceCsv(id)
          : await instructorApi.liveRegistrationsCsv(id);
      await Share.share({ title: `${mode}-${id.slice(0, 8)}.csv`, message: csv });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  if (loading && classes.length === 0) return <LoadingView label="Loading live classes…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      <View style={styles.topRow}>
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
          {classes.length} {classes.length === 1 ? 'session' : 'sessions'}
        </Text>
        <AppButton
          title="Schedule class"
          icon={<Plus size={15} color={palette.primaryForeground} />}
          onPress={openSchedule}
        />
      </View>

      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      {classes.length === 0 ? (
        <EmptyState title="No live classes scheduled" />
      ) : (
        classes.map((cls) => (
          <Card key={cls.id}>
            <View style={styles.rowBetween}>
              <Badge
                label={cls.status}
                tone={
                  cls.status === 'LIVE'
                    ? 'destructive'
                    : cls.status === 'SCHEDULED'
                      ? 'primary'
                      : 'neutral'
                }
              />
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                {formatDateTime(cls.startsAt)} · {cls.durationMin}m
              </Text>
            </View>

            <Text style={{ color: palette.foreground, fontSize: 16, fontFamily: 'Inter_600SemiBold' }}>{cls.title}</Text>
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
              {cls.courseTitle} · Provider: {cls.provider}
              {cls.registrationMode !== 'OFF' ? ` · Reg: ${cls.registrationCount ?? 0}` : ''}
            </Text>

            <View style={styles.actionsRow}>
              {cls.status === 'SCHEDULED' ? (
                <AppButton
                  title="Start & host"
                  icon={<Play size={14} color={palette.primaryForeground} />}
                  loading={busyId === cls.id}
                  onPress={() => void startClass(cls)}
                  style={{ flex: 1 }}
                />
              ) : null}
              {cls.status === 'LIVE' ? (
                <>
                  <AppButton
                    title="Host room"
                    icon={<Radio size={14} color={palette.primaryForeground} />}
                    onPress={() =>
                      navigation.navigate('LiveClassroom', { liveClassId: cls.id, title: cls.title })
                    }
                    style={{ flex: 1 }}
                  />
                  <AppButton
                    title="End"
                    variant="destructive"
                    icon={<Square size={14} color={palette.destructiveForeground} />}
                    loading={busyId === cls.id}
                    onPress={() => endClass(cls)}
                  />
                </>
              ) : null}
              {cls.status === 'SCHEDULED' ? (
                <AppButton
                  title="Cancel"
                  variant="outline"
                  onPress={() => cancelClass(cls)}
                />
              ) : null}
            </View>

            <View style={styles.actionsRow}>
              <AppButton
                title="Attendance"
                variant="secondary"
                icon={<Users size={13} color={palette.primary} />}
                onPress={() => void instructorApi.liveAttendance(cls.id).then(setAttReport).catch((e) => setError(String(e)))}
              />
              {cls.registrationMode !== 'OFF' ? (
                <AppButton
                  title="Registrations"
                  variant="outline"
                  onPress={() => void instructorApi.liveRegistrations(cls.id).then(setRegReport).catch((e) => setError(String(e)))}
                />
              ) : null}
            </View>
          </Card>
        ))
      )}

      <Modal visible={modal} animationType="slide" onRequestClose={() => setModal(false)}>
        <View style={[styles.modalRoot, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
          <AppBackdrop />
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>Schedule live class</Text>
            <TouchableOpacity onPress={() => setModal(false)} style={{ padding: 8 }}>
              <X size={20} color={palette.foreground} />
            </TouchableOpacity>
          </View>
          <AppScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>Course *</Text>
            <View style={styles.chipsWrap}>
              {courses.map((c) => (
                <TouchableOpacity
                  key={c.id}
                  onPress={() => setCourseId(c.id)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: courseId === c.id ? palette.primary : palette.muted,
                      borderColor: courseId === c.id ? palette.primary : palette.border,
                    },
                  ]}
                >
                  <Text style={{ color: courseId === c.id ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                    {c.title}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <AppInput
              label="Zoom meeting or webinar link *"
              value={zoomLink}
              onChangeText={setZoomLink}
              autoCapitalize="none"
              keyboardType="url"
              placeholder="https://us06web.zoom.us/j/…"
            />
            <AppInput label="Class title *" value={title} onChangeText={setTitle} autoCapitalize="sentences" />
            <AppInput label="Description (optional)" value={desc} onChangeText={setDesc} multiline autoCapitalize="sentences" />
            <AppInput label="Start time (UTC ISO) *" value={startsAt} onChangeText={setStartsAt} />
            <AppInput label="Duration (minutes)" value={durationMin} onChangeText={setDurationMin} keyboardType="number-pad" />
            <AppInput label="Attendance completion threshold (%)" value={completionPct} onChangeText={setCompletionPct} keyboardType="number-pad" />

            <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>Registration</Text>
            <View style={styles.chipsWrap}>
              {LIVE_REGISTRATION_MODES.map((m) => (
                <TouchableOpacity
                  key={m}
                  onPress={() => setRegMode(m)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: regMode === m ? palette.primary : palette.muted,
                      borderColor: regMode === m ? palette.primary : palette.border,
                    },
                  ]}
                >
                  <Text style={{ color: regMode === m ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                    {m}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            {regMode !== 'OFF' ? (
              <AppInput label="Seat limit (optional)" value={capacity} onChangeText={setCapacity} keyboardType="number-pad" />
            ) : null}

            <AppButton title="Create live class" loading={saving} onPress={() => void schedule()} />
          </AppScrollView>
        </View>
      </Modal>

      <Modal visible={attReport !== null} animationType="slide" onRequestClose={() => setAttReport(null)}>
        {attReport ? (
          <View style={[styles.modalRoot, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
            <AppBackdrop />
            <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
              <Text style={[styles.modalTitle, { color: palette.foreground }]}>Attendance ({attReport.rows.length})</Text>
              <TouchableOpacity onPress={() => setAttReport(null)} style={{ padding: 8 }}>
                <X size={20} color={palette.foreground} />
              </TouchableOpacity>
            </View>
            <AppScrollView contentContainerStyle={styles.modalBody}>
              <AppButton
                title="Export CSV"
                variant="outline"
                icon={<Download size={14} color={palette.primary} />}
                onPress={() => void exportCsv('attendance', attReport.liveClass.id)}
              />
              {attReport.rows.map((r) => (
                <Card key={r.userId}>
                  <View style={styles.rowBetween}>
                    <Text style={{ color: palette.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 14 }}>{r.displayName}</Text>
                    <Badge label={`${r.percent}%`} tone={r.present ? 'success' : 'neutral'} />
                  </View>
                  <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                    {Math.round(r.durationSec / 60)} min attended
                  </Text>
                </Card>
              ))}
            </AppScrollView>
          </View>
        ) : null}
      </Modal>

      <Modal visible={regReport !== null} animationType="slide" onRequestClose={() => setRegReport(null)}>
        {regReport ? (
          <View style={[styles.modalRoot, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
            <AppBackdrop />
            <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
              <Text style={[styles.modalTitle, { color: palette.foreground }]}>Registrations ({regReport.rows.length})</Text>
              <TouchableOpacity onPress={() => setRegReport(null)} style={{ padding: 8 }}>
                <X size={20} color={palette.foreground} />
              </TouchableOpacity>
            </View>
            <AppScrollView contentContainerStyle={styles.modalBody}>
              <AppButton
                title="Export CSV"
                variant="outline"
                icon={<Download size={14} color={palette.primary} />}
                onPress={() => void exportCsv('registrations', regReport.liveClass.id)}
              />
              {regReport.rows.map((r) => (
                <Card key={r.userId}>
                  <Text style={{ color: palette.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 14 }}>{r.displayName}</Text>
                  <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                    {r.email ?? '—'} · {r.enrolled ? 'Enrolled' : 'Guest'} · {formatDateTime(r.registeredAt)}
                  </Text>
                </Card>
              ))}
            </AppScrollView>
          </View>
        ) : null}
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 12, paddingVertical: 7 },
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
