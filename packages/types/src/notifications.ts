import { z } from 'zod';

/** What happened. The message text is built in the browser from the kind and `data`. */
export const NOTIFICATION_KINDS = [
  'COURSE_CHANGES_REQUESTED',
  'COURSE_PUBLISHED',
  'APPLICATION_APPROVED',
  'APPLICATION_REJECTED',
  'COLLABORATOR_INVITED',
  'ASSIGNMENT_REVIEWED',
  'WORKING_REVIEWED',
  'CONTACT_MESSAGE',
  'LIVE_CLASS_SCHEDULED',
  'LIVE_CLASS_RESCHEDULED',
  'LIVE_CLASS_CANCELLED',
  'LIVE_CLASS_STARTED',
  'COURSE_NOW_PAID',
] as const;
export const NotificationKindSchema = z.enum(NOTIFICATION_KINDS);
export type NotificationKind = z.infer<typeof NotificationKindSchema>;

export const NotificationSchema = z.object({
  id: z.string().uuid(),
  kind: NotificationKindSchema,
  /** Values for the message: courseTitle, note, lessonTitle, outcome, … */
  data: z.record(z.string(), z.string()).catch({}),
  /** Path without locale, e.g. "/instructor/courses/<id>". */
  link: z.string().nullable(),
  readAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type AppNotification = z.infer<typeof NotificationSchema>;

export const NotificationListSchema = z.object({
  items: z.array(NotificationSchema),
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationList = z.infer<typeof NotificationListSchema>;

/**
 * Something happened in a running live class. Sent as LIVE_CLASS_STARTED with `data.event`, so
 * apps that don't know these events still show "the class is live". The rest of `data`:
 * liveClassId, classTitle, courseTitle, refId (launch or question id), text (quiz title or the
 * question) and, for a quiz, closesAt.
 */
export const LIVE_NOTIFICATION_EVENTS = ['QUIZ_LAUNCHED', 'QUESTION_ASKED'] as const;
export type LiveNotificationEvent = (typeof LIVE_NOTIFICATION_EVENTS)[number];

export function liveNotificationEvent(item: Pick<AppNotification, 'kind' | 'data'>): LiveNotificationEvent | null {
  if (item.kind !== 'LIVE_CLASS_STARTED') return null;
  return LIVE_NOTIFICATION_EVENTS.find((event) => event === item.data.event) ?? null;
}

/** How many notifications the bell shows. */
export const NOTIFICATION_LIST_LIMIT = 20;
