import { type LiveClassSummary } from '@obgyn/types';
import { useNavigation } from '@react-navigation/native';
import { type NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Calendar, Clock, Radio } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { liveApi } from '../../api/endpoints';
import {
  AppButton,
  Badge,
  Banner,
  Card,
  EmptyState,
  LoadingView,
  Screen,
} from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { useResponsive } from '../../theme/responsive';
import { fonts, spacing, typography, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

type Nav = NativeStackNavigationProp<AppStackParamList>;

export function LiveClassListScreen() {
  const palette = usePalette();
  const { scaleFont } = useResponsive();
  const navigation = useNavigation<Nav>();
  const [items, setItems] = useState<LiveClassSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      const res = await liveApi.mine();
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load live classes.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const unsub = navigation.addListener('focus', () => {
      void load();
    });
    return unsub;
  }, [load, navigation]);

  const upcoming = items.filter((i) => i.status === 'LIVE' || i.status === 'SCHEDULED');
  const past = items.filter((i) => i.status === 'ENDED' || i.status === 'CANCELLED');

  if (loading) {
    return <LoadingView label="Loading live classes..." />;
  }

  const renderCard = (cls: LiveClassSummary) => (
    <Card key={cls.id}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.courseMeta, { color: palette.primary }]}>{cls.courseTitle}</Text>
          <Text style={[styles.title, { color: palette.foreground }]}>{cls.title}</Text>
        </View>
        <Badge
          label={cls.status}
          tone={
            cls.status === 'LIVE'
              ? 'success'
              : cls.status === 'SCHEDULED'
                ? 'primary'
                : cls.status === 'CANCELLED'
                  ? 'destructive'
                  : 'neutral'
          }
        />
      </View>

      {cls.description ? (
        <Text style={[styles.desc, { color: palette.mutedForeground }]} numberOfLines={2}>
          {cls.description}
        </Text>
      ) : null}

      <View style={styles.metaRow}>
        <View style={styles.metaItem}>
          <Calendar size={14} color={palette.mutedForeground} />
          <Text style={[styles.metaText, { color: palette.mutedForeground }]}>
            {formatDateTime(cls.startsAt)}
          </Text>
        </View>
        <View style={styles.metaItem}>
          <Clock size={14} color={palette.mutedForeground} />
          <Text style={[styles.metaText, { color: palette.mutedForeground }]}>
            {cls.durationMin} min
          </Text>
        </View>
      </View>

      <View style={styles.badgeRow}>
        {cls.registered ? <Badge label="Registered" tone="success" /> : null}
        {cls.myPercent !== null && cls.myPercent !== undefined ? (
          <Badge label={`Attendance ${cls.myPercent}%`} tone="neutral" />
        ) : null}
      </View>

      <View style={styles.actions}>
        {cls.registrationMode !== 'OFF' && cls.status !== 'ENDED' && cls.status !== 'CANCELLED' ? (
          <AppButton
            title={cls.registered ? 'Edit Registration' : 'Register'}
            variant="secondary"
            onPress={() =>
              navigation.navigate('LiveRegistration', {
                liveClassId: cls.id,
                title: cls.title,
              })
            }
            style={{ flex: 1, minWidth: 130 }}
          />
        ) : null}
        {cls.status !== 'CANCELLED' ? (
          <AppButton
            title={cls.status === 'LIVE' ? 'Join Live Class' : 'Classroom'}
            icon={<Radio size={16} color={palette.primaryForeground} />}
            onPress={() =>
              navigation.navigate('LiveClassroom', {
                liveClassId: cls.id,
                title: cls.title,
              })
            }
            style={{ flex: 1, minWidth: 130 }}
          />
        ) : null}
      </View>
    </Card>
  );

  return (
    <Screen edges={['top', 'left', 'right']} refreshing={refreshing} onRefresh={() => void load(true)}>
      <Text style={[styles.screenTitle, { color: palette.foreground, fontFamily: 'Inter_700Bold', fontSize: scaleFont(22) }]}>
        Live Classes
      </Text>
      {error ? <Banner message={error} tone="destructive" /> : null}

      {items.length === 0 ? (
        <EmptyState
          title="No live classes scheduled"
          subtitle="Upcoming Zoom lectures and Q&A sessions for your courses will appear here."
        />
      ) : null}

      {upcoming.length > 0 ? (
        <View style={{ gap: spacing.md }}>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
            Upcoming & Live ({upcoming.length})
          </Text>
          {upcoming.map(renderCard)}
        </View>
      ) : null}

      {past.length > 0 ? (
        <View style={{ gap: spacing.md }}>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
            Past & Cancelled ({past.length})
          </Text>
          {past.map(renderCard)}
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  screenTitle: {
    ...typography.pageTitle,
  },
  sectionTitle: {
    ...typography.heading,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  courseMeta: {
    ...typography.meta,
    fontFamily: fonts.semibold,
  },
  title: {
    ...typography.subheading,
    marginTop: 2,
  },
  desc: {
    ...typography.bodyMuted,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaText: {
    ...typography.caption,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
