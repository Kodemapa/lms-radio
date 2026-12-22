import { canEditCourse, type LiveAttendanceReport, type LiveClassSummary, type LiveRegistrationsReport } from '@obgyn/types';
import { useNavigation } from '@react-navigation/native';
import { type NativeStackNavigationProp } from '@react-navigation/native-stack';
import { CalendarClock, ClipboardList, Download, ExternalLink, Pencil, Users, X, XCircle } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { instructorApi } from '../../api/instructor-endpoints';
import { AppScrollView } from '../../components/AppScrollView';
import { toast } from '../../components/Toast';
import { AppBackdrop, AppButton, AppInput, Badge, Card } from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { fonts, spacing, typography, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';
import { saveCsvFile } from '../../utils/save-csv';
import { LivePill, LiveStatusBadge } from './LiveStatusBadge';
import {
  LIVE,
  REGISTRATION_MODE_STAFF_LABEL,
  attendanceCounts,
  liveErrorMessage,
  minutesLabel,
  registrationCount,
} from './liveText';

type Nav = NativeStackNavigationProp<AppStackParamList>;

/**
 * Staff data for the Live tab and the studio (desktop: Instructor → Live classes): every class
 * in the courses this person teaches, and the courses they may schedule in (owner or editor,
 * not retired). `items` stays null until the first successful load, so a failed request is
 * never shown as "no classes".
 */
export function useStaffLiveClasses() {
  const [items, setItems] = useState<LiveClassSummary[] | null>(null);
  const [courses, setCourses] = useState<{ id: string; title: string }[]>([]);
  const [editableCourseIds, setEditableCourseIds] = useState<ReadonlySet<string>>(new Set());
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      const [list, rows] = await Promise.all([instructorApi.liveClasses(), instructorApi.courses()]);
      const editable = rows.filter((c) => canEditCourse(c.myRole));
      setEditableCourseIds(new Set(editable.map((c) => c.id)));
      setCourses(editable.filter((c) => c.status !== 'RETIRED').map((c) => ({ id: c.id, title: c.title })));
      setItems(list.items);
    } catch (err) {
      setError(liveErrorMessage(err, LIVE.loadFailed));
    } finally {
      setRefreshing(false);
    }
  }, []);

  const canEdit = useCallback((cls: LiveClassSummary) => editableCourseIds.has(cls.courseId), [editableCourseIds]);
  return { items, courses, canEdit, refreshing, error, load };
}

/**
 * Course team's list of live classes, as on the desktop course → Live classes tab: status,
 * type, host, linked lesson, registration and attendance counts, and the actions the
 * person's course role allows (open classroom, registrations, attendance, edit/reschedule,
 * cancel). The API checks every action again.
 */
export function StaffLiveClassList({
  items,
  showCourse = true,
  canEdit,
  onEdit,
  onChanged,
  emptyText = LIVE.noUpcoming,
}: {
  items: LiveClassSummary[];
  showCourse?: boolean;
  /** Owner/editor of the class's course: may edit, reschedule and cancel. */
  canEdit: (cls: LiveClassSummary) => boolean;
  onEdit: (cls: LiveClassSummary) => void;
  onChanged: () => void;
  emptyText?: string;
}) {
  const palette = usePalette();
  const navigation = useNavigation<Nav>();
  const [cancelling, setCancelling] = useState<LiveClassSummary | null>(null);
  const [attendance, setAttendance] = useState<LiveAttendanceReport | null>(null);
  const [registrations, setRegistrations] = useState<LiveRegistrationsReport | null>(null);
  const [loadingReport, setLoadingReport] = useState<string | null>(null);

  const openReport = async (kind: 'attendance' | 'registrations', cls: LiveClassSummary) => {
    setLoadingReport(`${kind}:${cls.id}`);
    try {
      if (kind === 'attendance') setAttendance(await instructorApi.liveAttendance(cls.id));
      else setRegistrations(await instructorApi.liveRegistrations(cls.id));
    } catch (err) {
      toast.error(liveErrorMessage(err, 'Something went wrong. Try again.'));
    } finally {
      setLoadingReport(null);
    }
  };

  if (items.length === 0) {
    return (
      <View style={[styles.empty, { borderColor: palette.border }]}>
        <Text style={[styles.emptyText, { color: palette.mutedForeground }]}>{emptyText}</Text>
      </View>
    );
  }

  const muted = { color: palette.mutedForeground };

  return (
    <View style={{ gap: spacing.md }}>
      {items.map((c) => {
        const open = c.status === 'SCHEDULED' || c.status === 'LIVE';
        const editable = canEdit(c);
        const meta = [
          `${formatDateTime(c.startsAt)} · ${minutesLabel(c.durationMin)}`,
          c.lessonTitle ? `completes “${c.lessonTitle}”` : null,
          c.zoomHost ? `Host: ${c.zoomHost}` : null,
        ]
          .filter(Boolean)
          .join(' · ');
        return (
          <Card key={c.id} style={c.status === 'LIVE' ? { borderColor: 'rgba(239, 68, 68, 0.5)', borderWidth: 2 } : undefined}>
            <View style={styles.pills}>
              <LiveStatusBadge status={c.status} />
              {c.provider === 'MOCK' ? <LivePill label={LIVE.mockBadge} tone="amber" /> : null}
              {c.format === 'WEBINAR' ? <LivePill label="Webinar" /> : null}
            </View>
            {showCourse ? (
              <Text style={[styles.course, { color: palette.primary }]} numberOfLines={2}>
                {c.courseTitle}
              </Text>
            ) : null}
            <Text style={[styles.title, { color: palette.foreground }]}>{c.title}</Text>
            <View style={styles.metaRow}>
              <CalendarClock size={14} color={palette.mutedForeground} />
              <Text style={[styles.meta, muted, { flex: 1 }]}>{meta}</Text>
            </View>
            {c.status === 'CANCELLED' && c.cancelReason ? <Text style={[styles.meta, muted]}>Cancelled: {c.cancelReason}</Text> : null}
            {c.registrationMode !== 'OFF' ? (
              <Text style={[styles.small, muted]}>
                {REGISTRATION_MODE_STAFF_LABEL[c.registrationMode]} · {registrationCount(c.registrationCount ?? 0, c.registrationCapacity)}
              </Text>
            ) : null}
            {c.attendeeCount !== undefined && (c.status === 'LIVE' || c.status === 'ENDED') ? (
              <Text style={[styles.small, muted]}>{attendanceCounts(c.attendeeCount, c.openQuestionCount ?? 0)}</Text>
            ) : null}

            <View style={styles.actions}>
              {open ? (
                <AppButton
                  title={c.status === 'LIVE' ? LIVE.openLive : LIVE.openClassroom}
                  icon={<ExternalLink size={14} color={palette.primaryForeground} />}
                  onPress={() => navigation.navigate('LiveClassroom', { liveClassId: c.id, title: c.title })}
                  style={styles.grow}
                />
              ) : null}
              {c.registrationMode !== 'OFF' ? (
                <AppButton
                  title={LIVE.registrations}
                  variant="outline"
                  loading={loadingReport === `registrations:${c.id}`}
                  icon={<ClipboardList size={14} color={palette.primary} />}
                  onPress={() => void openReport('registrations', c)}
                  style={styles.grow}
                />
              ) : null}
              {c.status !== 'SCHEDULED' && c.status !== 'CANCELLED' ? (
                <AppButton
                  title={LIVE.attendance}
                  variant="outline"
                  loading={loadingReport === `attendance:${c.id}`}
                  icon={<Users size={14} color={palette.primary} />}
                  onPress={() => void openReport('attendance', c)}
                  style={styles.grow}
                />
              ) : null}
              {editable && open ? (
                <AppButton
                  title={c.status === 'LIVE' ? LIVE.edit : LIVE.reschedule}
                  variant="outline"
                  icon={<Pencil size={14} color={palette.primary} />}
                  onPress={() => onEdit(c)}
                  style={styles.grow}
                />
              ) : null}
              {editable && c.status === 'SCHEDULED' ? (
                <AppButton
                  title={LIVE.cancel}
                  variant="ghost"
                  icon={<XCircle size={14} color={palette.destructive} />}
                  onPress={() => setCancelling(c)}
                  style={styles.grow}
                />
              ) : null}
            </View>
          </Card>
        );
      })}

      {cancelling ? (
        <CancelClassModal
          cls={cancelling}
          onClose={() => setCancelling(null)}
          onCancelled={() => {
            setCancelling(null);
            onChanged();
          }}
        />
      ) : null}
      {attendance ? <AttendanceModal report={attendance} onClose={() => setAttendance(null)} /> : null}
      {registrations ? <RegistrationsModal report={registrations} onClose={() => setRegistrations(null)} /> : null}
    </View>
  );
}

function CancelClassModal({ cls, onClose, onCancelled }: { cls: LiveClassSummary; onClose: () => void; onCancelled: () => void }) {
  const palette = usePalette();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cancel = async () => {
    setBusy(true);
    setError(null);
    try {
      await instructorApi.cancelLiveClass(cls.id, reason.trim() || undefined);
      toast.success(LIVE.toast.cancelled);
      onCancelled();
    } catch (err) {
      setError(liveErrorMessage(err, 'Something went wrong. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.dialogBackdrop}>
        <View style={[styles.dialog, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Text style={[styles.dialogTitle, { color: palette.foreground }]} accessibilityRole="header">
            {LIVE.cancelTitle}
          </Text>
          <Text style={[styles.meta, { color: palette.mutedForeground }]}>{cls.title}</Text>
          <Text style={[styles.meta, { color: palette.mutedForeground }]}>{LIVE.cancelBody}</Text>
          <AppInput label={LIVE.cancelReason} value={reason} onChangeText={setReason} multiline maxLength={300} autoCapitalize="sentences" />
          {error ? (
            <Text accessibilityRole="alert" style={[styles.meta, { color: palette.destructive }]}>
              {error}
            </Text>
          ) : null}
          <View style={styles.dialogActions}>
            <AppButton title={LIVE.back} variant="outline" onPress={onClose} style={styles.grow} />
            <AppButton title={LIVE.cancelConfirm} variant="destructive" loading={busy} disabled={busy} onPress={() => void cancel()} style={styles.grow} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function ReportModal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={[styles.sheet, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
        <AppBackdrop />
        <View style={[styles.sheetHeader, { borderBottomColor: palette.border }]}>
          <Text style={[styles.sheetTitle, { color: palette.foreground }]} numberOfLines={2} accessibilityRole="header">
            {title}
          </Text>
          <TouchableOpacity onPress={onClose} style={{ padding: 10 }} accessibilityRole="button" accessibilityLabel="Close">
            <X size={20} color={palette.foreground} />
          </TouchableOpacity>
        </View>
        <AppScrollView contentContainerStyle={styles.sheetBody}>{children}</AppScrollView>
      </View>
    </Modal>
  );
}

/** Fetches the report CSV and saves it as a real file (Downloads on Android, Files on iOS). */
function CsvDownloadButton({ kind, liveClassId }: { kind: 'attendance' | 'registrations'; liveClassId: string }) {
  const palette = usePalette();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const csv =
        kind === 'attendance'
          ? await instructorApi.liveAttendanceCsv(liveClassId)
          : await instructorApi.liveRegistrationsCsv(liveClassId);
      const saved = await saveCsvFile(`live-${kind}-${liveClassId.slice(0, 8)}`, csv);
      toast.success(`CSV downloaded successfully. Saved to ${saved.location} as ${saved.fileName}.`);
    } catch (err) {
      toast.error(liveErrorMessage(err, 'CSV download failed.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AppButton
      title="Download CSV"
      variant="outline"
      icon={<Download size={14} color={palette.primary} />}
      loading={busy}
      onPress={() => void download()}
    />
  );
}

function AttendanceModal({ report, onClose }: { report: LiveAttendanceReport; onClose: () => void }) {
  const palette = usePalette();
  const attended = report.rows.filter((r) => r.durationSec > 0).length;
  const muted = { color: palette.mutedForeground };
  return (
    <ReportModal title={`Attendance · ${report.liveClass.title}`} onClose={onClose}>
      <Text style={[styles.meta, muted]}>
        {attended} of {report.enrolledCount} enrolled learners attended · class length {Math.round(report.classDurationSec / 60)} min
      </Text>
      <CsvDownloadButton kind="attendance" liveClassId={report.liveClass.id} />
      {report.rows.length === 0 ? <Text style={[styles.meta, muted]}>No enrolled learners yet.</Text> : null}
      {report.rows.map((r) => (
        <Card key={r.userId}>
          <View style={styles.rowBetween}>
            <Text style={[styles.rowName, { color: palette.foreground }]}>{r.displayName}</Text>
            <Badge label={`${r.percent}%`} tone={r.present ? 'success' : 'neutral'} />
          </View>
          <Text style={[styles.small, muted]}>
            {Math.round(r.durationSec / 60)} min
            {r.firstJoinAt ? ` · Joined ${formatDateTime(r.firstJoinAt)}` : ''}
            {r.present ? ' · In class' : r.lastLeaveAt ? ` · Left ${formatDateTime(r.lastLeaveAt)}` : ''}
          </Text>
          {report.quizzes.length ? (
            <Text style={[styles.small, muted]}>
              {report.quizzes.map((q, i) => `Quiz ${i + 1}: ${r.quizScores[i] ?? '—'}${r.quizScores[i] !== null && r.quizScores[i] !== undefined ? '%' : ''}`).join(' · ')}
            </Text>
          ) : null}
        </Card>
      ))}
    </ReportModal>
  );
}

function RegistrationsModal({ report, onClose }: { report: LiveRegistrationsReport; onClose: () => void }) {
  const palette = usePalette();
  const muted = { color: palette.mutedForeground };
  return (
    <ReportModal title={`Registrations · ${report.liveClass.title}`} onClose={onClose}>
      <Text style={[styles.meta, muted]}>{registrationCount(report.rows.length, report.liveClass.registrationCapacity)}</Text>
      <CsvDownloadButton kind="registrations" liveClassId={report.liveClass.id} />
      {report.rows.length === 0 ? <Text style={[styles.meta, muted]}>No one has registered yet.</Text> : null}
      {report.rows.map((r) => (
        <Card key={r.userId}>
          <Text style={[styles.rowName, { color: palette.foreground }]}>{r.displayName}</Text>
          <Text style={[styles.small, muted]}>
            {r.email ?? '—'} · Enrolled in course: {r.enrolled ? 'Yes' : 'No'} · Registered {formatDateTime(r.registeredAt)}
          </Text>
          {report.fields.map((f) =>
            r.answers[f.key] !== undefined && r.answers[f.key] !== '' ? (
              <Text key={f.key} style={[styles.small, { color: palette.foreground }]}>
                {f.label}: {String(r.answers[f.key])}
              </Text>
            ) : null,
          )}
        </Card>
      ))}
    </ReportModal>
  );
}

const styles = StyleSheet.create({
  empty: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 14, padding: spacing.lg },
  emptyText: { fontFamily: fonts.regular, fontSize: 14, textAlign: 'center' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  course: { fontFamily: fonts.semibold, fontSize: 12 },
  title: { ...typography.subheading },
  metaRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  meta: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
  small: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  grow: { flexGrow: 1, minWidth: 140 },
  dialogBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  dialog: { borderRadius: 18, borderWidth: 1, padding: 20, gap: 12 },
  dialogTitle: { ...typography.heading },
  dialogActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  sheet: { flex: 1 },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sheetTitle: { ...typography.heading, flex: 1 },
  sheetBody: { padding: 16, gap: 12, paddingBottom: 40 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowName: { fontFamily: fonts.semibold, fontSize: 14, flex: 1 },
});
