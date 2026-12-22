import { type LiveClassStatus, type LiveFormat, type LiveRegistrationMode, type ZoomLinkInfo } from '@obgyn/types';
import { ApiError } from '../../api/client';

/**
 * Live classes wording, copied from the desktop/web app (apps/web/messages/en.json → Live) so
 * both apps say the same thing. The mobile app is English-only for now; when it gets i18n,
 * these become message keys.
 */
export const LIVE = {
  staffTitle: 'Live classes',
  myTitle: 'Live classes',
  staffIntro: "Classes in every course you teach. Schedule a new one here or from a course's Live classes tab.",
  tabIntro:
    'Schedule classes that learners join inside the LMS (no Zoom app needed). Enrolled learners are notified when a class is scheduled, moved, cancelled or started.',
  schedule: 'Schedule class',
  upcoming: 'Upcoming and live',
  past: 'Past classes',
  noClasses: 'No live classes here yet.',
  noUpcoming: 'No upcoming classes.',
  loadFailed: "Live classes couldn't be loaded.",
  retry: 'Try again',
  joinNow: 'Join live class',
  openClassroom: 'Open classroom',
  openLive: 'Open live class',
  opensWhenStarted: 'You can join once the instructor starts the class.',
  mockBadge: 'Development mock meeting',
  edit: 'Edit',
  reschedule: 'Reschedule',
  cancel: 'Cancel class',
  cancelTitle: 'Cancel this class?',
  cancelBody: "The Zoom meeting is deleted and enrolled learners are notified. This can't be undone.",
  cancelReason: 'Reason (optional, shown to learners)',
  cancelConfirm: 'Cancel class',
  back: 'Back',
  attendance: 'Attendance',
  registrations: 'Registrations',
  registrationRequiredHint: 'Registration is required to join.',
  register: 'Register',
  registered: 'Registered',
  manageRegistration: 'Your registration',
  hostInZoom: 'Host in Zoom',
  hostInZoomHint: 'Start the meeting in your Zoom app. Learners watch it here, in the desktop and Android apps.',
  start: 'Start class',
  end: 'End class',
  endTitle: 'End the class for everyone?',
  endBody: 'The meeting closes for every learner, any running quiz is closed, and attendance is finalised.',
  leave: 'Leave meeting',
  waitingTitle: "The class hasn't started yet",
  waitingHost: "Start the class when you're ready. Learners can join once it has started.",
  waitingLearner: 'Keep this page open: you can join as soon as the instructor starts. You can already post questions.',
  readyTitle: 'The class is live',
  youLeft: 'You left the meeting',
  join: 'Join class',
  rejoin: 'Rejoin',
  joining: 'Joining…',
  joinFailed: "Couldn't join the meeting. Try again.",
  appRequiredTitle: 'Watch this class in the GIFS app',
  appRequiredBody:
    'To protect the class, it can be watched only in the GIFS desktop app (Windows, Mac) or the GIFS Android app, where screenshots and screen recording are blocked. You can still post questions here.',
  cancelledTitle: 'This class was cancelled',
  endedTitle: 'This class has ended',
  reconnecting: 'Reconnecting…',
  toast: {
    scheduled: 'Class scheduled. Enrolled learners were notified.',
    updated: 'Class updated.',
    cancelled: 'Class cancelled. Learners were notified.',
    ended: 'The class has ended for everyone.',
  },
  form: {
    newTitle: 'Schedule a live class',
    editTitle: 'Edit live class',
    intro:
      'Create the meeting or webinar in Zoom first, then paste its link here. Learners watch it inside the GIFS desktop and Android apps.',
    course: 'Course',
    zoomLink: 'Zoom meeting or webinar link',
    zoomLinkHint:
      'Copy the invite link from the Zoom app or zoom.us. The LMS only reads it: nothing in Zoom is changed. Learners never see the link.',
    checkLink: 'Check link',
    checkingLink: 'Checking…',
    linkMock: 'Link accepted (development mock: not checked with Zoom).',
    formatFromZoom: 'Set by the Zoom link (meeting or webinar).',
    title: 'Title',
    description: 'What the class covers (optional)',
    startsAt: 'Starts',
    duration: 'Length',
    format: 'Type',
    formatFixed: 'The type can’t be changed after scheduling. Cancel and schedule again to change it.',
    lesson: 'Curriculum lesson',
    noLesson: 'Not linked to a lesson',
    lessonHint: 'Attending enough of the class completes this lesson for the learner.',
    noLiveLessons: 'Add a “Live class” lesson in the Curriculum tab to link classes to the course outline.',
    completion: 'Attendance needed to complete (%)',
    completionHint: 'Share of the class a learner must attend.',
    invalid: 'Check the title, start time and length.',
    schedule: 'Schedule class',
    save: 'Save changes',
    cancel: 'Cancel',
    startFixedLive: 'The class is live, so its start time can’t be changed.',
  },
} as const;

export const STATUS_LABEL: Record<LiveClassStatus, string> = {
  SCHEDULED: 'Scheduled',
  LIVE: 'Live now',
  ENDED: 'Ended',
  CANCELLED: 'Cancelled',
};

export const FORMAT_LABEL: Record<LiveFormat, string> = { MEETING: 'Meeting', WEBINAR: 'Webinar' };

export const FORMAT_HINT: Record<LiveFormat, string> = {
  MEETING: 'Everyone can speak and share video. Uses a Zoom meeting licence.',
  WEBINAR: 'You present; learners watch, listen and ask questions in the Q&A panel. Needs a Zoom host with the Webinars licence.',
};

export const REGISTRATION_MODE_STAFF_LABEL: Record<LiveRegistrationMode, string> = {
  OFF: 'No registration',
  ENROLLED: 'Registration: enrolled learners',
  OPEN: 'Registration: open to anyone signed in',
};

/** Zoom settings that change how learners join (shown to the instructor; not errors). */
export const LINK_WARNINGS: Record<ZoomLinkInfo['warnings'][number], string> = {
  INSTANT: 'This is an instant Zoom meeting: it ends when the host leaves. Schedule the meeting in Zoom instead.',
  WAITING_ROOM:
    "The waiting room is on in Zoom: you'll need to admit each learner. Turn it off for this meeting in Zoom to let them straight in.",
  NO_FIXED_TIME: 'This Zoom meeting has no fixed time. Set the class time below.',
  IN_PAST: "Zoom's time for this meeting has passed. Check the link, or set the class time below.",
};

export const minutesLabel = (count: number) => `${count} ${count === 1 ? 'minute' : 'minutes'}`;

export const linkFound = (info: ZoomLinkInfo) =>
  `Found in Zoom: ${FORMAT_LABEL[info.format]}${info.account ? ` · ${info.account}` : ''}`;

export const attendanceCounts = (attendees: number, open: number) =>
  `${attendees} ${attendees === 1 ? 'learner' : 'learners'} attended · ${open} open ${open === 1 ? 'question' : 'questions'}`;

export const registrationCount = (count: number, capacity: number | null) =>
  capacity
    ? `${count} of ${capacity} seats taken`
    : count === 0
      ? 'No one registered yet'
      : `${count} registered`;

/** API error codes for live classes, worded as on the desktop app (Live.errors). */
const ERRORS: Record<string, string> = {
  START_IN_PAST: 'The start time is in the past.',
  PCPNDT_BLOCKED: 'This text refers to determining fetal sex, which is prohibited under the PC-PNDT Act.',
  LESSON_NOT_LIVE_CLASS: 'Pick a lesson of type “Live class”.',
  CLASS_LIVE: 'The class is live. End it first.',
  CLASS_CLOSED: 'This class has ended or was cancelled.',
  CLASS_NOT_LIVE: "The class hasn't started yet.",
  ZOOM_UNAVAILABLE: "Zoom couldn't be reached. Try again in a moment.",
  ZOOM_NOT_CONFIGURED: "Live classes aren't set up on this server yet (Zoom credentials missing).",
  ZOOM_NO_HOST_FREE:
    'Every Zoom host that can run this class is already booked at that time. Pick another time, or shorten an overlapping class.',
  ZOOM_NO_SUITABLE_HOST: 'No Zoom host is licensed for this class (webinar licence or capacity). Ask an administrator to add one.',
  ZOOM_HOST_BUSY: 'The class is live and its Zoom host is booked right after it, so it can’t be extended that far.',
  ZOOM_HOST_MISSING: 'The Zoom host this class was booked on is no longer configured. Ask an administrator.',
  ZOOM_AVAILABILITY_UNVERIFIED:
    "We couldn't check the Zoom hosts' own calendars, so the class wasn't booked (nothing in Zoom was changed). Try again in a few minutes, or ask an administrator.",
  ZOOM_HOST_RECURRING_NO_TIME:
    "No Zoom host could be booked: the free host has a recurring Zoom meeting or webinar with no fixed time, which could start at any moment, so the class wasn't booked (nothing in Zoom was changed). Ask an administrator to give it a fixed schedule in Zoom or to add a Zoom user for the LMS.",
  ZOOM_LINK_INVALID: "That isn't a Zoom meeting or webinar link. Copy the invite link from Zoom (it looks like https://zoom.us/j/12345678901).",
  ZOOM_LINK_REQUIRED: 'Paste the Zoom link of the meeting or webinar you created in Zoom.',
  ZOOM_LINK_NOT_FOUND:
    'Zoom has no meeting or webinar with this link in the Zoom accounts the LMS uses. Check the link, and that it was created in one of those accounts.',
  ZOOM_REGISTRATION_ON:
    'Registration is on for this meeting in Zoom. Turn it off in Zoom (the LMS handles registration), then check the link again.',
  ZOOM_AUTH_REQUIRED:
    'This meeting only lets people signed in to Zoom join. Turn off "Only authenticated users can join" for it in Zoom, then check the link again.',
  ZOOM_FORMAT_CHANGED: 'The new link is a different type (meeting or webinar). Cancel this class and schedule a new one instead.',
  ZOOM_ACCOUNT_MISSING: "The Zoom account this class's meeting belongs to is no longer set up in the LMS. Ask an administrator.",
  LIVE_APP_REQUIRED: 'Live classes can be watched only in the GIFS desktop or Android app.',
  ZOOM_NOT_OURS: "Zoom reports that this meeting wasn't created by the LMS, so it was left unchanged. Cancel this class and schedule a new one.",
  ZOOM_MEETING_GONE: "This class's Zoom meeting no longer exists. Cancel this class and schedule a new one.",
  QUIZ_EMPTY: 'This quiz has no questions yet.',
  QUIZ_IS_EXAM: "Timed exams can't be launched in a live class.",
  TOO_FAST: "You're sending questions too quickly. Wait a few seconds.",
  QUIZ_CLOSED: 'Time is up: this quiz has closed.',
  ALREADY_SUBMITTED: "You've already submitted this quiz.",
};

/** The desktop wording for a known API error code; otherwise the server's message or the fallback. */
export function liveErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.code && ERRORS[err.code]) return ERRORS[err.code]!;
  return err instanceof Error && err.message ? err.message : fallback;
}
