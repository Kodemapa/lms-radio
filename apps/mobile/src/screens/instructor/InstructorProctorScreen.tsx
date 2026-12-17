import { type ExamReport, type ProctorDashboard } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { AlertTriangle, Check, Eye, Flag, Send, ShieldAlert, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Image, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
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
import { usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

type Props = NativeStackScreenProps<AppStackParamList, 'InstructorProctor'>;

export function InstructorProctorScreen({ route, navigation }: Props) {
  const { lessonId, title } = route.params;
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [dash, setDash] = useState<ProctorDashboard | null>(null);
  const [broadcastMsg, setBroadcastMsg] = useState('');
  const [sessionMsg, setSessionMsg] = useState<Record<string, string>>({});
  const [report, setReport] = useState<ExamReport | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      if (title) navigation.setOptions({ title: `Proctor · ${title}` });
      const data = await instructorApi.proctorDashboard(lessonId);
      setDash(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load proctor dashboard.');
    } finally {
      setLoading(false);
    }
  }, [lessonId, navigation, title]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 8000);
    return () => clearInterval(id);
  }, [load]);

  const sendBroadcast = async () => {
    if (!broadcastMsg.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await instructorApi.noticeAllExam(lessonId, broadcastMsg.trim());
      setBroadcastMsg('');
      setNotice(`Notice sent to ${res.sent} active sittings.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Broadcast failed.');
    } finally {
      setBusy(false);
    }
  };

  const sessionAction = async (
    sessionId: string,
    kind: 'warn' | 'notice' | 'terminate',
  ) => {
    const msg = (sessionMsg[sessionId] ?? '').trim();
    if (msg.length < 2) {
      setError('Enter a message/reason first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (kind === 'warn') await instructorApi.warnExamSession(sessionId, msg);
      else if (kind === 'notice') await instructorApi.noticeExamSession(sessionId, msg);
      else await instructorApi.terminateExamSession(sessionId, msg);
      setSessionMsg((prev) => ({ ...prev, [sessionId]: '' }));
      setNotice(`Action "${kind}" sent.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const openReport = async (sessionId: string) => {
    try {
      const rep = await instructorApi.examSessionReport(sessionId);
      setReviewNote(rep.review.note ?? '');
      setReport(rep);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load integrity report.');
    }
  };

  const reviewSession = async (status: 'CLEARED' | 'FLAGGED') => {
    if (!report) return;
    setBusy(true);
    try {
      const updated = await instructorApi.reviewExamSession(report.sessionId, {
        status,
        note: reviewNote.trim() || undefined,
      });
      setReport(updated);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review save failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !dash) return <LoadingView label="Loading proctor console…" />;

  return (
    <Screen refreshing={false} onRefresh={() => void load()}>
      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      <Banner
        tone="primary"
        message="Live multi-cam WebRTC video grid stays browser-only; alerts, AI evidence snapshots, warnings, terminations & integrity review are live here."
      />

      {dash ? (
        <>
          <Card tone="wash">
            <Text style={{ color: palette.foreground, fontSize: 16, fontFamily: 'Inter_600SemiBold' }}>
              {dash.lesson.title}
            </Text>
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
              {dash.enrolledCount} enrolled · {dash.sessions.length} sittings · {dash.lesson.durationMin}m
            </Text>
            <AppInput
              label="Broadcast message to all active learners"
              value={broadcastMsg}
              onChangeText={setBroadcastMsg}
              placeholder="10 minutes remaining…"
              autoCapitalize="sentences"
            />
            <AppButton
              title="Send to all active"
              icon={<Send size={14} color={palette.primaryForeground} />}
              loading={busy}
              onPress={() => void sendBroadcast()}
            />
          </Card>

          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
            Candidate sittings ({dash.sessions.length})
          </Text>

          {dash.sessions.length === 0 ? (
            <EmptyState title="No learners have started this exam yet" />
          ) : (
            dash.sessions.map((s) => (
              <Card key={s.id}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>
                      {s.learner.name}
                    </Text>
                    <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                      {s.status} · Integrity {s.integrity}% · Warnings {s.warningCount} · Alerts {s.alertCount}
                    </Text>
                  </View>
                  <Badge
                    label={s.review}
                    tone={s.review === 'CLEARED' ? 'success' : s.review === 'FLAGGED' ? 'destructive' : 'neutral'}
                  />
                </View>

                <View style={styles.badges}>
                  <Badge label={s.online ? 'Online' : 'Offline'} tone={s.online ? 'success' : 'destructive'} />
                  <Badge label={s.cameraOn ? 'Cam ON' : 'Cam OFF'} tone={s.cameraOn ? 'primary' : 'accent'} />
                  {!s.tabVisible ? <Badge label="Tab hidden!" tone="destructive" /> : null}
                  {s.scorePercent !== null ? <Badge label={`Score ${s.scorePercent}%`} tone="primary" /> : null}
                </View>

                <AppButton
                  title="Integrity report & review"
                  variant="outline"
                  icon={<Eye size={14} color={palette.primary} />}
                  onPress={() => void openReport(s.id)}
                />

                {s.status === 'IN_PROGRESS' ? (
                  <>
                    <AppInput
                      label="Message / Warning / Termination reason"
                      value={sessionMsg[s.id] ?? ''}
                      onChangeText={(txt) => setSessionMsg((prev) => ({ ...prev, [s.id]: txt }))}
                      autoCapitalize="sentences"
                    />
                    <View style={styles.actionsRow}>
                      <AppButton
                        title="Notice"
                        variant="secondary"
                        onPress={() => void sessionAction(s.id, 'notice')}
                        style={{ flex: 1 }}
                      />
                      <AppButton
                        title="Warn"
                        icon={<AlertTriangle size={13} color={palette.primaryForeground} />}
                        onPress={() => void sessionAction(s.id, 'warn')}
                        style={{ flex: 1 }}
                      />
                      <AppButton
                        title="End"
                        variant="destructive"
                        icon={<ShieldAlert size={13} color={palette.destructiveForeground} />}
                        onPress={() => void sessionAction(s.id, 'terminate')}
                      />
                    </View>
                  </>
                ) : null}
              </Card>
            ))
          )}

          {dash.events.length > 0 ? (
            <Card>
              <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
                Recent proctor events ({dash.events.length})
              </Text>
              {dash.events.slice(0, 20).map((ev) => (
                <View key={ev.id} style={[styles.subRow, { borderTopColor: palette.border }]}>
                  <View style={styles.rowBetween}>
                    <Badge label={ev.kind} tone="accent" />
                    <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                      {formatDateTime(ev.at)}
                    </Text>
                  </View>
                  {ev.snapshot ? (
                    <AppButton
                      title="View evidence snapshot"
                      variant="outline"
                      onPress={() =>
                        void instructorApi
                          .proctorSnapshot(ev.id)
                          .then((res) => setSnapshotUrl(res.dataUrl))
                          .catch((e) => setError(String(e)))
                      }
                    />
                  ) : null}
                </View>
              ))}
            </Card>
          ) : null}
        </>
      ) : null}

      <Modal visible={report !== null} animationType="slide" onRequestClose={() => setReport(null)}>
        {report ? (
          <View style={[styles.modalRoot, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
            <AppBackdrop />
            <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
              <Text style={[styles.modalTitle, { color: palette.foreground }]}>{report.learner.name}</Text>
              <TouchableOpacity onPress={() => setReport(null)} style={{ padding: 8 }}>
                <X size={20} color={palette.foreground} />
              </TouchableOpacity>
            </View>
            <AppScrollView contentContainerStyle={styles.modalBody}>
              <Card tone="wash">
                <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>
                  Integrity: {report.integrity.score}% ({report.integrity.risk} risk)
                </Text>
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
                  Score: {report.scorePercent ?? '—'}% · Warnings: {report.warningCount} · Review: {report.review.status}
                </Text>
              </Card>
              <AppInput label="Review note (optional)" value={reviewNote} onChangeText={setReviewNote} multiline autoCapitalize="sentences" />
              <View style={styles.actionsRow}>
                <AppButton
                  title="Clear sitting"
                  icon={<Check size={14} color={palette.primaryForeground} />}
                  loading={busy}
                  onPress={() => void reviewSession('CLEARED')}
                  style={{ flex: 1 }}
                />
                <AppButton
                  title="Flag sitting"
                  variant="destructive"
                  icon={<Flag size={14} color={palette.destructiveForeground} />}
                  loading={busy}
                  onPress={() => void reviewSession('FLAGGED')}
                  style={{ flex: 1 }}
                />
              </View>
            </AppScrollView>
          </View>
        ) : null}
      </Modal>

      <Modal visible={snapshotUrl !== null} animationType="fade" onRequestClose={() => setSnapshotUrl(null)}>
        <View style={[styles.modalRoot, { backgroundColor: '#000000', paddingTop: insets.top + 16 }]}>
          <TouchableOpacity onPress={() => setSnapshotUrl(null)} style={{ alignSelf: 'flex-end', padding: 16 }}>
            <X size={24} color="#ffffff" />
          </TouchableOpacity>
          {snapshotUrl ? (
            <Image source={{ uri: snapshotUrl }} style={{ flex: 1 }} resizeMode="contain" />
          ) : null}
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { fontSize: 17, fontFamily: 'Inter_600SemiBold' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  subRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, gap: 6 },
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
