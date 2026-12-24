import { liveNotificationEvent } from '@obgyn/types';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { notificationsApi } from '../api/endpoints';
import {
  markLiveAlertSeen,
  onLiveAlertTap,
  prepareLiveAlerts,
  resetLiveAlerts,
  showLiveAlert,
  type LiveAlert,
} from './liveAlerts';

const POLL_MS = 15_000;
/** After a long pause (app in the background) don't announce what is long over. */
const MAX_AGE_MS = 5 * 60_000;

/**
 * Announces live class questions and quizzes on every screen of the app while someone is signed
 * in. Inside the classroom the live state brings them at once (LiveClassroomScreen); each one is
 * announced only once. Renders nothing.
 */
export function LiveAlertsWatcher({ userId, onOpen }: { userId: string; onOpen: (alert: LiveAlert) => void }) {
  const open = useRef(onOpen);
  open.current = onOpen;

  useEffect(() => onLiveAlertTap((alert) => open.current(alert)), []);

  useEffect(() => {
    let active = true;
    let busy = false;
    /** null until the first look: what is already in the list isn't news. */
    let lastCount: number | null = null;
    resetLiveAlerts();
    void prepareLiveAlerts();

    const check = async () => {
      if (busy || AppState.currentState !== 'active') return;
      busy = true;
      try {
        const count = await notificationsApi.unreadCount();
        if (!active || count === lastCount) return;
        const { items } = await notificationsApi.list();
        if (!active) return;
        const first = lastCount === null;
        lastCount = count;
        for (const item of [...items].reverse()) {
          const event = liveNotificationEvent(item);
          const { refId, liveClassId, classTitle, text, closesAt } = item.data;
          if (!event || !refId || !liveClassId) continue;
          const over =
            Date.now() - new Date(item.createdAt).getTime() > MAX_AGE_MS ||
            (closesAt !== undefined && new Date(closesAt).getTime() <= Date.now());
          if (first || item.readAt || over) markLiveAlertSeen(event, refId);
          else void showLiveAlert({ event, refId, liveClassId, classTitle: classTitle ?? 'Live class', text: text ?? '' });
        }
      } catch {
        // Offline: the next check tries again.
      } finally {
        busy = false;
      }
    };

    void check();
    const timer = setInterval(() => void check(), POLL_MS);
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void check();
    });
    return () => {
      active = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [userId]);

  return null;
}
