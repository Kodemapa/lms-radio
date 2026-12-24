import { type LiveNotificationEvent } from '@obgyn/types';
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { toast } from '../components/Toast';

/**
 * Alerts for a running live class: the instructor asked a question or launched a quiz.
 * Shown as a phone notification (expo-notifications, scheduled on the device), which also appears
 * over Zoom's meeting screen. Without permission, or in a build made before the module was
 * added, a toast is shown inside the app instead.
 *
 * These come from the app while it is running. Alerts while the app is closed need push
 * notifications (Firebase / APNs), which this project doesn't use yet.
 */
export interface LiveAlert {
  event: LiveNotificationEvent;
  /** Quiz launch id or question id: each is announced once, whichever source reports it first. */
  refId: string;
  liveClassId: string;
  classTitle: string;
  /** Quiz title or the question. */
  text: string;
}

const CHANNEL_ID = 'live-class';
const hasNative = requireOptionalNativeModule('ExpoNotificationScheduler') !== null;

const announced = new Set<string>();
const keyOf = (event: LiveNotificationEvent, refId: string) => `${event}:${refId}`;

/** Already on screen (or already seen): don't announce it later. */
export function markLiveAlertSeen(event: LiveNotificationEvent, refId: string): void {
  announced.add(keyOf(event, refId));
}

export function resetLiveAlerts(): void {
  announced.clear();
}

export function liveAlertTitle(event: LiveNotificationEvent): string {
  return event === 'QUIZ_LAUNCHED' ? 'Quiz started' : 'New question from your instructor';
}

let ready: Promise<boolean> | null = null;

async function setUp(): Promise<boolean> {
  // Imported only when present: the package throws on import in older builds.
  const Notifications = await import('expo-notifications');
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    // Android 13+ shows the permission question only once a channel exists.
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Live class questions and quizzes',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  return current.canAskAgain ? (await Notifications.requestPermissionsAsync()).granted : false;
}

/** Asks for permission once per app start. True when phone notifications can be shown. */
export function prepareLiveAlerts(): Promise<boolean> {
  if (!hasNative) return Promise.resolve(false);
  ready ??= setUp().catch(() => false);
  return ready;
}

export async function showLiveAlert(alert: LiveAlert): Promise<void> {
  const key = keyOf(alert.event, alert.refId);
  if (announced.has(key)) return;
  announced.add(key);
  const title = liveAlertTitle(alert.event);
  try {
    if (await prepareLiveAlerts()) {
      const Notifications = await import('expo-notifications');
      await Notifications.scheduleNotificationAsync({
        content: { title, subtitle: alert.classTitle, body: alert.text, sound: true, data: { ...alert } },
        trigger: Platform.OS === 'android' ? { channelId: CHANNEL_ID } : null,
      });
      return;
    }
  } catch {
    // Fall back to the in-app message below.
  }
  toast.info(`${title}: ${alert.text}`);
}

type TapHandler = (alert: LiveAlert) => boolean;
let classroomTapHandler: TapHandler | null = null;

/** The open classroom gets the first chance to handle a tap; it returns false to decline. */
export function setClassroomTapHandler(handler: TapHandler): () => void {
  classroomTapHandler = handler;
  return () => {
    if (classroomTapHandler === handler) classroomTapHandler = null;
  };
}

function readAlert(data: unknown): LiveAlert | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Partial<LiveAlert>;
  return (d.event === 'QUIZ_LAUNCHED' || d.event === 'QUESTION_ASKED') && typeof d.liveClassId === 'string'
    ? { event: d.event, refId: d.refId ?? '', liveClassId: d.liveClassId, classTitle: d.classTitle ?? 'Live class', text: d.text ?? '' }
    : null;
}

/** Runs `open` when a live alert is tapped, unless the open classroom handles it itself. */
export function onLiveAlertTap(open: (alert: LiveAlert) => void): () => void {
  if (!hasNative) return () => undefined;
  let active = true;
  let remove: (() => void) | undefined;
  void import('expo-notifications')
    .then((Notifications) => {
      if (!active) return;
      const sub = Notifications.addNotificationResponseReceivedListener((response) => {
        const alert = readAlert(response.notification.request.content.data);
        if (alert && !classroomTapHandler?.(alert)) open(alert);
      });
      remove = () => sub.remove();
    })
    .catch(() => undefined);
  return () => {
    active = false;
    remove?.();
  };
}
