import { type LiveClassSummary } from '@obgyn/types';
import { useFocusEffect } from '@react-navigation/native';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { CalendarPlus } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppButton, Banner, LoadingView, Screen } from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { fonts, spacing, typography, usePalette } from '../../theme/tokens';
import { LIVE } from '../live/liveText';
import { ScheduleClassModal } from '../live/ScheduleClassModal';
import { StaffLiveClassList, useStaffLiveClasses } from '../live/StaffLiveClasses';

type Props = NativeStackScreenProps<AppStackParamList, 'InstructorLiveClasses'>;

/**
 * Live classes studio: the mobile version of the desktop Instructor → Live classes page, with
 * the course tab's management actions (edit, reschedule, cancel, attendance, registrations)
 * on each class, since phones have no separate course view for them. Start and End are in
 * the classroom, as on desktop.
 */
export function InstructorLiveClassesScreen({ navigation, route }: Props) {
  const palette = usePalette();
  const { items, courses, canEdit, refreshing, error, load } = useStaffLiveClasses();
  const [editing, setEditing] = useState<{ existing: LiveClassSummary | null } | null>(null);

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load]),
  );

  // Opened from the Live tab's "Schedule" button: open the form once courses have loaded.
  const openScheduleRequested = route.params?.openSchedule === true;
  useEffect(() => {
    if (!openScheduleRequested || items === null) return;
    navigation.setParams({ openSchedule: undefined });
    if (courses.length) setEditing({ existing: null });
  }, [openScheduleRequested, items, courses.length, navigation]);

  const open = useMemo(() => (items ?? []).filter((c) => c.status === 'LIVE' || c.status === 'SCHEDULED'), [items]);
  const past = useMemo(() => (items ?? []).filter((c) => c.status === 'ENDED' || c.status === 'CANCELLED').reverse(), [items]);

  if (items === null && !error) return <LoadingView label="Loading live classes…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      <View style={styles.header}>
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text style={[styles.title, { color: palette.foreground }]} accessibilityRole="header">
            {LIVE.staffTitle}
          </Text>
          <Text style={[styles.intro, { color: palette.mutedForeground }]}>{LIVE.staffIntro}</Text>
        </View>
        {courses.length ? (
          <AppButton
            title={LIVE.schedule}
            icon={<CalendarPlus size={15} color={palette.primaryForeground} />}
            onPress={() => setEditing({ existing: null })}
          />
        ) : null}
      </View>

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
              <StaffLiveClassList
                items={past}
                canEdit={canEdit}
                onEdit={(c) => setEditing({ existing: c })}
                onChanged={() => void load(true)}
              />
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

const styles = StyleSheet.create({
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  title: { ...typography.pageTitle },
  intro: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
  section: { gap: spacing.sm },
  sectionTitle: { ...typography.heading },
});
