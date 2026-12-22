import { type LiveClassSummary } from '@obgyn/types';
import { useNavigation } from '@react-navigation/native';
import { type NativeStackNavigationProp } from '@react-navigation/native-stack';
import { CalendarClock, CalendarPlus, CheckCircle2, ClipboardPen, Radio, Video } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { liveApi } from '../../api/endpoints';
import { AppButton, Banner, Card, LoadingView, Screen } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { MenuButton } from '../../navigation/AppDrawer';
import { type AppStackParamList } from '../../navigation/types';
import { useResponsive } from '../../theme/responsive';
import { fonts, spacing, typography, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';
import { LivePill, LiveStatusBadge } from './LiveStatusBadge';
import { LIVE, liveErrorMessage, minutesLabel } from './liveText';
import { ScheduleClassModal } from './ScheduleClassModal';
import { StaffLiveClassList, useStaffLiveClasses } from './StaffLiveClasses';

type Nav = NativeStackNavigationProp<AppStackParamList>;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Live tab. Learners: their classes, as on desktop My learning → Live classes. Course staff
 * (instructors, admins): every class in the courses they teach, as on desktop Instructor →
 * Live classes, with Schedule in the top-right corner.
 */
export function LiveClassListScreen() {
  const { user } = useAuth();
  // Same roles that can open the Live Classes Studio; the API enforces it too.
  const staff = user?.role === 'FACULTY' || user?.role === 'ADMIN';
  return staff ? <StaffLiveTab /> : <LearnerLiveTab />;
}

function TitleRow({ action }: { action?: React.ReactNode }) {
  const palette = usePalette();
  const { scaleFont } = useResponsive();
  return (
    <View style={styles.titleRow}>
      <MenuButton />
      <Text
        style={[styles.screenTitle, styles.titleText, { color: palette.foreground, fontSize: scaleFont(22) }]}
        numberOfLines={1}
        accessibilityRole="header"
      >
        {LIVE.myTitle}
      </Text>
      {action}
    </View>
  );
}

function StaffLiveTab() {
  const palette = usePalette();
  const { items, courses, canEdit, refreshing, error, load } = useStaffLiveClasses();
  const navigation = useNavigation<Nav>();
  const [editing, setEditing] = useState<{ existing: LiveClassSummary | null } | null>(null);

  useEffect(() => {
    void load();
    return navigation.addListener('focus', () => void load());
  }, [load, navigation]);

  const open = useMemo(() => (items ?? []).filter((c) => c.status === 'LIVE' || c.status === 'SCHEDULED'), [items]);
  const past = useMemo(() => (items ?? []).filter((c) => c.status === 'ENDED' || c.status === 'CANCELLED').reverse(), [items]);

  if (items === null && !error) return <LoadingView label="Loading live classes…" />;

  return (
    <Screen edges={['top', 'left', 'right']} refreshing={refreshing} onRefresh={() => void load(true)}>
      <TitleRow
        action={
          courses.length ? (
            <AppButton
              title="Schedule"
              icon={<CalendarPlus size={16} color={palette.primaryForeground} />}
              onPress={() => setEditing({ existing: null })}
            />
          ) : null
        }
      />
      <Text style={[styles.intro, { color: palette.mutedForeground }]}>{LIVE.staffIntro}</Text>
      {error ? <Banner message={error} tone="destructive" /> : null}
      {error && items === null ? <AppButton title={LIVE.retry} variant="outline" onPress={() => void load(true)} /> : null}

      {items !== null ? (
        <>
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: palette.foreground }]} accessibilityRole="header">
              {LIVE.upcoming}
            </Text>
            <StaffLiveClassList
              items={open}
              emptyText={LIVE.noClasses}
              canEdit={canEdit}
              onEdit={(c) => setEditing({ existing: c })}
              onChanged={() => void load(true)}
            />
          </View>
          {past.length ? (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: palette.foreground }]} accessibilityRole="header">
                {LIVE.past}
              </Text>
              <StaffLiveClassList items={past} canEdit={canEdit} onEdit={(c) => setEditing({ existing: c })} onChanged={() => void load(true)} />
            </View>
          ) : null}
        </>
      ) : null}

      {editing ? (
        <ScheduleClassModal
          key={editing.existing?.id ?? 'new'}
          courses={courses}
          existing={editing.existing}
          onClose={() => setEditing(null)}
          onSaved={() => void load(true)}
        />
      ) : null}
    </Screen>
  );
}

function LearnerLiveTab() {
  const palette = usePalette();
  const navigation = useNavigation<Nav>();
  /** null until the first successful load: a failed request is never shown as "no classes". */
  const [items, setItems] = useState<LiveClassSummary[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      const res = await liveApi.mine();
      setItems(res.items);
    } catch (err) {
      setError(liveErrorMessage(err, LIVE.loadFailed));
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return navigation.addListener('focus', () => void load());
  }, [load, navigation]);

  // Live now and upcoming first; finished ones only from the last week (as on desktop).
  const upcoming = useMemo(
    () =>
      (items ?? [])
        .filter((c) => c.status === 'LIVE' || c.status === 'SCHEDULED')
        .sort((a, b) => Number(b.status === 'LIVE') - Number(a.status === 'LIVE') || a.startsAt.localeCompare(b.startsAt)),
    [items],
  );
  const past = useMemo(
    () =>
      (items ?? [])
        .filter((c) => (c.status === 'ENDED' || c.status === 'CANCELLED') && new Date(c.startsAt).getTime() > Date.now() - WEEK_MS)
        .sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
    [items],
  );

  if (items === null && !error) return <LoadingView label="Loading live classes…" />;

  return (
    <Screen edges={['top', 'left', 'right']} refreshing={refreshing} onRefresh={() => void load(true)}>
      <TitleRow />
      {error ? <Banner message={error} tone="destructive" /> : null}
      {error && items === null ? <AppButton title={LIVE.retry} variant="outline" onPress={() => void load(true)} /> : null}

      {items !== null && upcoming.length === 0 && past.length === 0 ? (
        <View style={[styles.empty, { borderColor: palette.border }]}>
          <Text style={[styles.emptyText, { color: palette.mutedForeground }]}>{LIVE.noClasses}</Text>
        </View>
      ) : null}

      {upcoming.length > 0 ? (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]} accessibilityRole="header">
            {LIVE.upcoming}
          </Text>
          {upcoming.map((c) => (
            <LearnerClassCard key={c.id} cls={c} />
          ))}
        </View>
      ) : null}

      {past.length > 0 ? (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]} accessibilityRole="header">
            {LIVE.past}
          </Text>
          {past.map((c) => (
            <LearnerClassCard key={c.id} cls={c} />
          ))}
        </View>
      ) : null}
    </Screen>
  );
}

/** One class for a learner, as the desktop LiveClassList card (learner variant). */
function LearnerClassCard({ cls: c }: { cls: LiveClassSummary }) {
  const palette = usePalette();
  const navigation = useNavigation<Nav>();
  const open = c.status === 'LIVE' || c.status === 'SCHEDULED';
  // Registration on and not yet registered: the card leads to the form instead of the classroom.
  const mustRegister = c.registrationMode !== 'OFF' && !c.registered;
  const muted = { color: palette.mutedForeground };

  return (
    <Card style={c.status === 'LIVE' ? { borderColor: 'rgba(239, 68, 68, 0.5)', borderWidth: 2 } : undefined}>
      <View style={styles.pills}>
        <LiveStatusBadge status={c.status} />
        {c.format === 'WEBINAR' ? <LivePill label="Webinar" /> : null}
        {c.registered && c.registrationMode !== 'OFF' ? (
          <View style={styles.registered}>
            <CheckCircle2 size={14} color={palette.success} />
            <Text style={[styles.registeredText, { color: palette.success }]}>{LIVE.registered}</Text>
          </View>
        ) : null}
      </View>
      <Text style={[styles.course, muted]} numberOfLines={2}>
        {c.courseTitle}
      </Text>
      <Text style={[styles.title, { color: palette.foreground }]}>{c.title}</Text>
      <View style={styles.metaRow}>
        <CalendarClock size={14} color={palette.mutedForeground} />
        <Text style={[styles.meta, muted, { flex: 1 }]}>
          {formatDateTime(c.startsAt)} · {minutesLabel(c.durationMin)}
        </Text>
      </View>
      {c.myPercent !== undefined && c.myPercent !== null && (c.status === 'ENDED' || c.status === 'LIVE') ? (
        <Text style={[styles.meta, { color: palette.foreground }]}>You attended {c.myPercent}% of this class.</Text>
      ) : null}
      {c.status === 'CANCELLED' && c.cancelReason ? <Text style={[styles.meta, muted]}>Cancelled: {c.cancelReason}</Text> : null}

      {open && mustRegister ? (
        <View style={styles.actions}>
          <AppButton
            title={LIVE.register}
            icon={<ClipboardPen size={16} color={palette.primaryForeground} />}
            onPress={() => navigation.navigate('LiveRegistration', { liveClassId: c.id, title: c.title })}
          />
          <Text style={[styles.small, muted]}>{LIVE.registrationRequiredHint}</Text>
        </View>
      ) : open ? (
        <View style={styles.actions}>
          <AppButton
            title={c.status === 'LIVE' ? LIVE.joinNow : LIVE.openClassroom}
            variant={c.status === 'LIVE' ? 'destructive' : 'primary'}
            icon={
              c.status === 'LIVE' ? (
                <Radio size={16} color={palette.destructiveForeground} />
              ) : (
                <Video size={16} color={palette.primaryForeground} />
              )
            }
            onPress={() => navigation.navigate('LiveClassroom', { liveClassId: c.id, title: c.title })}
          />
          {c.status === 'SCHEDULED' ? <Text style={[styles.small, muted]}>{LIVE.opensWhenStarted}</Text> : null}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  screenTitle: { ...typography.pageTitle },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  titleText: { flex: 1, minWidth: 0 },
  intro: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
  section: { gap: spacing.sm },
  sectionTitle: { ...typography.heading },
  empty: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 14, padding: spacing.lg },
  emptyText: { fontFamily: fonts.regular, fontSize: 14, textAlign: 'center' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  registered: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  registeredText: { fontFamily: fonts.medium, fontSize: 12 },
  course: { fontFamily: fonts.regular, fontSize: 12 },
  title: { ...typography.subheading },
  metaRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  meta: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
  small: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 },
  actions: { gap: 6, marginTop: spacing.xs },
});
