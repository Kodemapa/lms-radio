import { liveNotificationEvent, type AppNotification } from '@obgyn/types';
import { useFocusEffect } from '@react-navigation/native';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { notificationsApi } from '../../api/endpoints';
import { AppButton, Badge, Banner, Card, EmptyState, LoadingView, Screen } from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { liveAlertTitle } from '../../notifications/liveAlerts';
import { typography, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

function describeNotification(item: AppNotification): { title: string; body: string } {
  const course = item.data.courseTitle ?? 'your course';
  const liveEvent = liveNotificationEvent(item);
  if (liveEvent) {
    return { title: liveAlertTitle(liveEvent), body: `${item.data.classTitle ?? course}: ${item.data.text ?? ''}` };
  }
  switch (item.kind) {
    case 'LIVE_CLASS_SCHEDULED':
      return { title: 'Live class scheduled', body: `New live class in ${course}.` };
    case 'LIVE_CLASS_RESCHEDULED':
      return { title: 'Live class rescheduled', body: `Schedule updated for ${course}.` };
    case 'LIVE_CLASS_CANCELLED':
      return { title: 'Live class cancelled', body: `A scheduled class in ${course} was cancelled.` };
    case 'LIVE_CLASS_STARTED':
      return { title: 'Live class started', body: `A live session in ${course} is live now.` };
    case 'ASSIGNMENT_REVIEWED':
      return { title: 'Assignment reviewed', body: `${item.data.lessonTitle ?? 'Assignment'} in ${course} was reviewed.` };
    case 'WORKING_REVIEWED':
      return { title: 'Imaging working reviewed', body: `Feedback posted for ${course}.` };
    case 'COURSE_NOW_PAID':
      return { title: 'Course pricing updated', body: `${course} now requires purchase for full access.` };
    case 'COURSE_PUBLISHED':
      return { title: 'Course published', body: `${course} is now live.` };
    case 'COURSE_CHANGES_REQUESTED':
      return { title: 'Course review update', body: `Review changes requested on ${course}.` };
    case 'APPLICATION_APPROVED':
      return { title: 'Instructor application approved', body: 'Your instructor status is active.' };
    case 'APPLICATION_REJECTED':
      return { title: 'Instructor application update', body: 'Please review your application status.' };
    case 'COLLABORATOR_INVITED':
      return { title: 'Course team invitation', body: `You were invited to collaborate on ${course}.` };
    case 'CONTACT_MESSAGE':
      return { title: 'New contact message', body: 'A new enquiry arrived in the inbox.' };
  }
}

/** The live class a question or quiz notification belongs to. */
function liveClassOf(item: AppNotification): { liveClassId: string; title: string } | null {
  return liveNotificationEvent(item) && item.data.liveClassId
    ? { liveClassId: item.data.liveClassId, title: item.data.classTitle ?? 'Live class' }
    : null;
}

export function NotificationsScreen({ navigation }: NativeStackScreenProps<AppStackParamList, 'Notifications'>) {
  const palette = usePalette();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await notificationsApi.list();
      setItems(res.items);
      setUnreadCount(res.unreadCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const markRead = async (id: string) => {
    await notificationsApi.markRead(id).catch(() => undefined);
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n)));
    setUnreadCount((c) => Math.max(0, c - 1));
  };

  const open = (item: AppNotification) => {
    if (!item.readAt) void markRead(item.id);
    const live = liveClassOf(item);
    if (live) navigation.navigate('LiveClassroom', live);
  };

  const markAllRead = async () => {
    await notificationsApi.markAllRead().catch(() => undefined);
    const now = new Date().toISOString();
    setItems((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? now })));
    setUnreadCount(0);
  };

  if (loading) return <LoadingView label="Loading notifications…" />;

  return (
    <Screen refreshing={false} onRefresh={() => void load()}>
      {error ? <Banner message={error} /> : null}
      {unreadCount > 0 ? (
        <AppButton title={`Mark all read (${unreadCount})`} variant="outline" onPress={markAllRead} />
      ) : null}

      {items.length === 0 ? (
        <EmptyState title="No notifications yet" subtitle="Course, live class, and grading updates appear here." />
      ) : (
        items.map((item) => {
          const desc = describeNotification(item);
          const unread = !item.readAt;
          return (
            <TouchableOpacity key={item.id} activeOpacity={0.85} onPress={() => open(item)}>
              <Card muted={!unread}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.title, { color: palette.foreground }]}>{desc.title}</Text>
                  {unread ? <Badge label="New" tone="accent" /> : null}
                </View>
                <Text style={{ color: palette.mutedForeground, ...typography.bodyMuted }}>{desc.body}</Text>
                <Text style={{ color: palette.mutedForeground, ...typography.caption }}>{formatDateTime(item.createdAt)}</Text>
              </Card>
            </TouchableOpacity>
          );
        })
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { ...typography.subheading, flex: 1 },
});
