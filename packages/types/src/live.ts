import { z } from 'zod';
import { ApplicationFieldTypeSchema } from './admin.js';

/**
 * Live classes (Zoom Meeting SDK inside the LMS), real-time Q&A, live quizzes and
 * attendance. See docs/02-ARCHITECTURE.md → "Live classes".
 */

export const LIVE_CLASS_STATUSES = ['SCHEDULED', 'LIVE', 'ENDED', 'CANCELLED'] as const;
export const LiveClassStatusSchema = z.enum(LIVE_CLASS_STATUSES);
export type LiveClassStatus = z.infer<typeof LiveClassStatusSchema>;

/** ZOOM: a real meeting. MOCK: development stand-in used when Zoom credentials are missing. */
export const LIVE_PROVIDERS = ['ZOOM', 'MOCK'] as const;
export const LiveProviderSchema = z.enum(LIVE_PROVIDERS);
export type LiveProvider = z.infer<typeof LiveProviderSchema>;

/**
 * MEETING: everyone can speak and share video (Zoom meeting licence).
 * WEBINAR: the host (and panelists) present, attendees watch and ask questions in the LMS
 * (Zoom Webinars add-on licence on the host user). Chosen when scheduling; fixed afterwards.
 */
export const LIVE_FORMATS = ['MEETING', 'WEBINAR'] as const;
export const LiveFormatSchema = z.enum(LIVE_FORMATS);
export type LiveFormat = z.infer<typeof LiveFormatSchema>;

/** Limits shared by the forms and the API. */
export const LIVE_LIMITS = {
  titleMax: 150,
  descriptionMax: 2000,
  durationMinMin: 10,
  durationMinMax: 600,
  questionMax: 1000,
  answerMax: 2000,
  quizSecondsMin: 30,
  quizSecondsMax: 3 * 60 * 60,
  /** Default share of the class a learner must attend for the linked lesson to complete. */
  defaultCompletionPercent: 75,
  cancelReasonMax: 300,
  /** Registration form: extra questions per class, and the largest seat limit. */
  registrationFieldsMax: 10,
  registrationCapacityMax: 10_000,
} as const;

// ---- Registration (LMS-13) ------------------------------------------------------------------

/**
 * OFF: every enrolled learner may join (no form). ENROLLED: enrolled learners must register
 * first. OPEN: anyone signed in may register, without enrolling in the course (e.g. a
 * public webinar); only registrants may join.
 */
export const LIVE_REGISTRATION_MODES = ['OFF', 'ENROLLED', 'OPEN'] as const;
export const LiveRegistrationModeSchema = z.enum(LIVE_REGISTRATION_MODES);
export type LiveRegistrationMode = z.infer<typeof LiveRegistrationModeSchema>;

/** One extra question on a class's registration form (same field types as the instructor application). */
export const LiveRegistrationFieldSchema = z
  .object({
    /** Stable answer key; never changes after the field is created. */
    key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
    label: z.string().trim().min(2).max(120),
    helpText: z.string().trim().max(300).nullable().default(null),
    type: ApplicationFieldTypeSchema,
    options: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
    required: z.boolean().default(false),
  })
  .superRefine((field, ctx) => {
    if (field.type === 'SELECT' && field.options.length < 2) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'A choice field needs at least 2 options' });
    }
    if (new Set(field.options).size !== field.options.length) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Options must be unique' });
    }
  });
export type LiveRegistrationField = z.infer<typeof LiveRegistrationFieldSchema>;

export const LiveRegistrationFieldsSchema = z
  .array(LiveRegistrationFieldSchema)
  .max(LIVE_LIMITS.registrationFieldsMax)
  .refine((fields) => new Set(fields.map((f) => f.key)).size === fields.length, { message: 'Field keys must be unique' });

/** Why a learner can't register right now (null = they can). */
export type LiveRegistrationBlock = 'NOT_REQUIRED' | 'NOT_ENROLLED' | 'CLASS_CLOSED' | 'REGISTRATION_CLOSED' | 'FULL';

/**
 * Whether registration is open for this learner. Pure, shared by the API and the browser.
 * Someone already registered may still edit their answers while registration is open,
 * even when the class is full.
 */
export function registrationBlock(
  cls: {
    registrationMode: LiveRegistrationMode;
    status: LiveClassStatus;
    startsAt: Date;
    durationMin: number;
    registrationCapacity: number | null;
    registrationClosesAt: Date | null;
  },
  ctx: { enrolled: boolean; registered: boolean; registeredCount: number; now: Date },
): LiveRegistrationBlock | null {
  if (cls.registrationMode === 'OFF') return 'NOT_REQUIRED';
  if (cls.status === 'ENDED' || cls.status === 'CANCELLED') return 'CLASS_CLOSED';
  if (cls.registrationMode === 'ENROLLED' && !ctx.enrolled) return 'NOT_ENROLLED';
  const closesAt = cls.registrationClosesAt ?? new Date(cls.startsAt.getTime() + cls.durationMin * 60_000);
  if (ctx.now >= closesAt) return 'REGISTRATION_CLOSED';
  if (!ctx.registered && cls.registrationCapacity !== null && ctx.registeredCount >= cls.registrationCapacity) return 'FULL';
  return null;
}

/** Seats left, or null when there is no limit. */
export function seatsLeft(capacity: number | null, registeredCount: number): number | null {
  return capacity === null ? null : Math.max(0, capacity - registeredCount);
}

/**
 * Attendance tuning. The classroom tab sends a heartbeat every `heartbeatSec` while the
 * learner is in the meeting; a gap longer than `heartbeatGapSec` starts a new segment.
 * The gap is generous because browsers slow timers in background tabs (the learner may be
 * answering a live quiz in another tab), and Zoom's own join/leave webhooks fill the rest.
 */
export const LIVE_ATTENDANCE = {
  heartbeatSec: 20,
  heartbeatGapSec: 150,
} as const;

/** How long a long-poll for classroom changes may wait. */
export const LIVE_POLL_WAIT_MS = 25_000;
/** A live quiz submission may arrive this long after the timer (auto-submit, network). */
export const LIVE_QUIZ_GRACE_MS = 30_000;

// ---- Attendance maths (pure, used by the API and tests) --------------------------------

export interface TimeSegment {
  joinedAt: Date;
  /** null: still in the meeting. */
  leftAt: Date | null;
}

/**
 * Seconds a learner attended inside the class window: the union of every segment (Zoom
 * join/leave and LMS heartbeats overlap; counting both would double the time), clipped to
 * [start, end]. Open segments count up to `end`.
 */
export function attendedSeconds(segments: TimeSegment[], start: Date, end: Date): number {
  const from = start.getTime();
  const to = end.getTime();
  if (to <= from) return 0;
  const ranges = segments
    .map((s) => [Math.max(from, s.joinedAt.getTime()), Math.min(to, (s.leftAt ?? end).getTime())] as const)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  let total = 0;
  let curStart = -1;
  let curEnd = -1;
  for (const [a, b] of ranges) {
    if (a > curEnd) {
      if (curEnd > curStart) total += curEnd - curStart;
      curStart = a;
      curEnd = b;
    } else if (b > curEnd) {
      curEnd = b;
    }
  }
  if (curEnd > curStart) total += curEnd - curStart;
  return Math.round(total / 1000);
}

/** Percentage of the class attended, 0–100. */
export function attendancePercent(attendedSec: number, classSec: number): number {
  if (classSec <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((attendedSec / classSec) * 100)));
}

/**
 * The window attendance is measured against: from when the class actually started (or was
 * scheduled to) until it ended; while it is live, until now.
 */
export function attendanceWindow(
  cls: { startsAt: Date; durationMin: number; startedAt: Date | null; endedAt: Date | null; status: LiveClassStatus },
  now: Date,
): { start: Date; end: Date } {
  const start = cls.startedAt ?? cls.startsAt;
  const end = cls.endedAt ?? (cls.status === 'LIVE' ? now : new Date(cls.startsAt.getTime() + cls.durationMin * 60_000));
  return { start, end: end < start ? start : end };
}

// ---- Instructor: scheduling -------------------------------------------------------------

/**
 * A Zoom link the instructor pasted: the meeting or webinar number it points to.
 * Accepts join links (…zoom.us/j/123…, /w/123… for webinars, /wc/join/123…, /s/123…, /my/…
 * is not a number and is refused) on zoom.us / zoomgov.com and their subdomains, or a bare
 * number. The passcode in the link (pwd=) is ignored: the LMS reads it from Zoom.
 */
export function parseZoomLink(input: string): { meetingNumber: string; webinarHint: boolean } | null {
  const text = input.trim();
  const bare = text.replace(/[\s-]/g, '');
  if (/^\d{9,12}$/.test(bare)) return { meetingNumber: bare, webinarHint: false };
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const zoomHost = ['zoom.us', 'zoomgov.com'].some((d) => host === d || host.endsWith(`.${d}`));
  if (!zoomHost || (url.protocol !== 'https:' && url.protocol !== 'http:')) return null;
  const match = url.pathname.match(/^\/(?:j|w|s|wc\/join|wc|webinar\/register)\/(\d{9,12})(?:\/|$)/i);
  if (!match) return null;
  return { meetingNumber: match[1]!, webinarHint: /^\/w\//i.test(url.pathname) };
}

export const LIVE_ZOOM_LINK_MAX = 500;
export const ZoomLinkSchema = z
  .string()
  .trim()
  .min(1)
  .max(LIVE_ZOOM_LINK_MAX)
  .refine((value) => parseZoomLink(value) !== null, { message: 'Not a Zoom meeting or webinar link' });

/** Instructor → "Check link": what Zoom says about a pasted link (read only). */
export const ZoomLinkCheckInputSchema = z.object({ zoomLink: ZoomLinkSchema });
export type ZoomLinkCheckInput = z.infer<typeof ZoomLinkCheckInputSchema>;

export const ZoomLinkInfoSchema = z.object({
  meetingNumber: z.string(),
  format: LiveFormatSchema,
  /** Zoom's title, and its next start time and length when it has a fixed schedule. */
  topic: z.string().nullable(),
  startsAt: z.string().datetime().nullable(),
  durationMin: z.number().int().nullable(),
  /** Which configured Zoom account the meeting belongs to (its label; never credentials). */
  account: z.string().nullable(),
  /** Zoom settings that change how learners join (shown to the instructor; not errors). */
  warnings: z.array(z.enum(['INSTANT', 'WAITING_ROOM', 'NO_FIXED_TIME', 'IN_PAST'])),
  /** Development only: no Zoom account is configured, nothing was checked. */
  mock: z.boolean(),
});
export type ZoomLinkInfo = z.infer<typeof ZoomLinkInfoSchema>;

export const LiveClassInputSchema = z.object({
  title: z.string().trim().min(1).max(LIVE_LIMITS.titleMax),
  description: z.string().trim().max(LIVE_LIMITS.descriptionMax).nullable().optional(),
  startsAt: z.string().datetime({ offset: true }),
  durationMin: z.number().int().min(LIVE_LIMITS.durationMinMin).max(LIVE_LIMITS.durationMinMax),
  /**
   * The Zoom meeting or webinar the instructor created in Zoom and pasted here. Required with
   * real Zoom (create); on update, a new link replaces the old one. The LMS only reads it.
   */
  zoomLink: ZoomLinkSchema.optional(),
  /** Development mock only (no Zoom account): meeting or webinar. With Zoom, Zoom decides. */
  format: LiveFormatSchema.optional(),
  /** A LIVE_CLASS lesson in the curriculum; attending enough of the class completes it. */
  lessonId: z.string().uuid().nullable().optional(),
  completionPercent: z.number().int().min(1).max(100).optional(),
  /** Registration form (LMS-13). Omitted = unchanged (on update) or OFF (on create). */
  registrationMode: LiveRegistrationModeSchema.optional(),
  registrationFields: LiveRegistrationFieldsSchema.optional(),
  registrationCapacity: z.number().int().min(1).max(LIVE_LIMITS.registrationCapacityMax).nullable().optional(),
  registrationClosesAt: z.string().datetime({ offset: true }).nullable().optional(),
});
export type LiveClassInput = z.infer<typeof LiveClassInputSchema>;

export const LiveClassSummarySchema = z.object({
  id: z.string().uuid(),
  courseId: z.string().uuid(),
  courseTitle: z.string(),
  courseSlug: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  startsAt: z.string().datetime(),
  durationMin: z.number().int(),
  status: LiveClassStatusSchema,
  provider: LiveProviderSchema,
  format: LiveFormatSchema.default('MEETING'),
  /** Staff lists only: the Zoom host (account user) the class is booked on. */
  zoomHost: z.string().nullable().optional(),
  /** Staff only: the Zoom link the class uses (learners never get it). */
  zoomLink: z.string().nullable().optional(),
  lessonId: z.string().uuid().nullable(),
  lessonTitle: z.string().nullable(),
  completionPercent: z.number().int(),
  startedAt: z.string().datetime().nullable(),
  endedAt: z.string().datetime().nullable(),
  cancelReason: z.string().nullable(),
  hostName: z.string().nullable(),
  /** Staff lists only: learners who joined, and open questions. */
  attendeeCount: z.number().int().optional(),
  openQuestionCount: z.number().int().optional(),
  /** Learner lists only: my attendance so far. */
  myPercent: z.number().int().nullable().optional(),
  registrationMode: LiveRegistrationModeSchema,
  registrationCapacity: z.number().int().nullable(),
  registrationClosesAt: z.string().datetime().nullable(),
  /** Staff lists and public listings: how many have registered. */
  registrationCount: z.number().int().optional(),
  /** Staff lists only: the registration questions (for editing the class). */
  registrationFields: z.array(LiveRegistrationFieldSchema).optional(),
  /** Learner lists only: I have registered. */
  registered: z.boolean().optional(),
});
export type LiveClassSummary = z.infer<typeof LiveClassSummarySchema>;

/** The registration page of one class, for the person looking at it. */
export const LiveRegistrationInfoSchema = z.object({
  liveClass: LiveClassSummarySchema,
  fields: z.array(LiveRegistrationFieldSchema),
  seatsLeft: z.number().int().nullable(),
  /** Why the learner can't register now (null = they can). */
  block: z.enum(['NOT_REQUIRED', 'NOT_ENROLLED', 'CLASS_CLOSED', 'REGISTRATION_CLOSED', 'FULL']).nullable(),
  registration: z
    .object({ answers: z.record(z.union([z.string(), z.number()])), registeredAt: z.string().datetime() })
    .nullable(),
});
export type LiveRegistrationInfo = z.infer<typeof LiveRegistrationInfoSchema>;

export const LiveRegistrationInputSchema = z.object({ answers: z.record(z.unknown()) });

/** Staff: everyone registered for a class. Emails are masked, as in the Students tab. */
export const LiveRegistrationsReportSchema = z.object({
  liveClass: LiveClassSummarySchema,
  fields: z.array(LiveRegistrationFieldSchema),
  rows: z.array(
    z.object({
      userId: z.string().uuid(),
      displayName: z.string(),
      email: z.string().nullable(),
      /** Enrolled in the course (OPEN classes also admit people who aren't). */
      enrolled: z.boolean(),
      answers: z.record(z.union([z.string(), z.number()])),
      registeredAt: z.string().datetime(),
    }),
  ),
});
export type LiveRegistrationsReport = z.infer<typeof LiveRegistrationsReportSchema>;

export const LiveClassListSchema = z.object({ items: z.array(LiveClassSummarySchema) });
export type LiveClassList = z.infer<typeof LiveClassListSchema>;

// ---- Classroom ----------------------------------------------------------------------------

export const LiveQuestionSchema = z.object({
  id: z.string().uuid(),
  text: z.string(),
  askedBy: z.string(),
  mine: z.boolean(),
  /** Posted by the course team (an instructor's question or announcement), not a learner. */
  fromHost: z.boolean().optional(),
  createdAt: z.string().datetime(),
  answer: z.string().nullable(),
  answeredBy: z.string().nullable(),
  answeredAt: z.string().datetime().nullable(),
  /** Staff only see hidden questions (learners never receive them, except their own). */
  hidden: z.boolean(),
});
export type LiveQuestion = z.infer<typeof LiveQuestionSchema>;

export const LiveActiveQuizSchema = z.object({
  launchId: z.string().uuid(),
  lessonId: z.string().uuid(),
  title: z.string(),
  questionCount: z.number().int(),
  launchedAt: z.string().datetime(),
  closesAt: z.string().datetime(),
  /** Learner: already submitted. */
  submitted: z.boolean(),
  /** Staff: how many learners have submitted. */
  submissions: z.number().int().optional(),
});
export type LiveActiveQuiz = z.infer<typeof LiveActiveQuizSchema>;

export const LiveClassroomStateSchema = z.object({
  version: z.number().int(),
  status: LiveClassStatusSchema,
  startsAt: z.string().datetime(),
  startedAt: z.string().datetime().nullable(),
  endedAt: z.string().datetime().nullable(),
  serverNow: z.string().datetime(),
  questions: z.array(LiveQuestionSchema),
  activeQuiz: LiveActiveQuizSchema.nullable(),
  /** Staff only: learners in the class right now. */
  presentCount: z.number().int().optional(),
});
export type LiveClassroomState = z.infer<typeof LiveClassroomStateSchema>;

export const LiveClassroomSchema = z.object({
  liveClass: LiveClassSummarySchema,
  /** HOST: course staff (starts/ends, answers, launches quizzes). ATTENDEE: learner. */
  role: z.enum(['HOST', 'ATTENDEE']),
  me: z.object({ displayName: z.string() }),
  watermark: z.object({ displayName: z.string(), userRef: z.string(), sessionRef: z.string() }),
  /**
   * Learners may watch only in the apps that block screenshots and recording (desktop,
   * Android). false: this device can't join; the classroom says which apps can.
   */
  canJoinHere: z.boolean().default(true),
});
export type LiveClassroom = z.infer<typeof LiveClassroomSchema>;

/** Where a request comes from (API: x-gifs-client header from the apps, or the desktop app's user agent). */
export const LIVE_CLIENTS = ['web', 'desktop', 'android', 'ios'] as const;
export type LiveClient = (typeof LIVE_CLIENTS)[number];
/** The desktop app adds this to its user agent. */
export const DESKTOP_USER_AGENT_MARK = 'GIFSDesktop/';

/** What the browser needs to join. Secrets (SDK secret, OAuth) never leave the API. */
export const LiveJoinSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('ZOOM'),
    format: LiveFormatSchema.default('MEETING'),
    sdkKey: z.string(),
    signature: z.string(),
    meetingNumber: z.string(),
    password: z.string(),
    userName: z.string(),
    userEmail: z.string(),
    /** Host only: lets the instructor start the meeting as host. */
    zak: z.string().nullable(),
    customerKey: z.string(),
    sdkVersion: z.string(),
  }),
  z.object({ mode: z.literal('MOCK'), format: LiveFormatSchema.default('MEETING'), userName: z.string(), host: z.boolean() }),
]);
export type LiveJoin = z.infer<typeof LiveJoinSchema>;

/** Admin diagnostics: one configured Zoom host (secrets never included). */
export const ZoomHostStatusSchema = z.object({
  key: z.string(),
  label: z.string(),
  /** The Zoom user, masked (e.g. cl***@example.org). */
  user: z.string(),
  formats: z.array(LiveFormatSchema),
  meetingCapacity: z.number().int().nullable(),
  webinarCapacity: z.number().int().nullable(),
  /** App credentials complete. */
  ready: z.boolean(),
  /** Last 4 characters of the Zoom account id, to tell shared and separate accounts apart. */
  accountRef: z.string().nullable(),
  /** Active bookings that haven't ended yet. */
  upcomingBookings: z.number().int(),
  /** Live check against Zoom (only when requested). */
  check: z
    .object({
      ok: z.boolean(),
      licensed: z.boolean().nullable(),
      webinar: z.boolean().nullable(),
      webinarCapacity: z.number().int().nullable(),
      meetingCapacity: z.number().int().nullable(),
      /** Why the check failed, or a licence mismatch with the configuration. */
      problems: z.array(z.string()),
    })
    .nullable(),
});
export type ZoomHostStatus = z.infer<typeof ZoomHostStatusSchema>;

export const ZoomHostsReportSchema = z.object({
  /** null: Zoom not configured and production (scheduling refused). */
  provider: LiveProviderSchema.nullable(),
  /** Where tokens and locks are shared: redis (all API processes) or memory (this process). */
  coordination: z.enum(['redis', 'memory']),
  bufferMin: z.number().int(),
  hosts: z.array(ZoomHostStatusSchema),
});
export type ZoomHostsReport = z.infer<typeof ZoomHostsReportSchema>;

export const LiveQuestionInputSchema = z.object({ text: z.string().trim().min(1).max(LIVE_LIMITS.questionMax) });
export const LiveAnswerInputSchema = z.object({ answer: z.string().trim().min(1).max(LIVE_LIMITS.answerMax) });

// ---- Live quiz ----------------------------------------------------------------------------

export const LiveQuizOptionSchema = z.object({
  lessonId: z.string().uuid(),
  title: z.string(),
  chapterTitle: z.string(),
  questionCount: z.number().int(),
  passPercent: z.number().int(),
});
export const LiveQuizChoicesSchema = z.object({
  quizzes: z.array(LiveQuizOptionSchema),
  chapters: z.array(z.object({ id: z.string().uuid(), title: z.string() })),
});
export type LiveQuizChoices = z.infer<typeof LiveQuizChoicesSchema>;

export const LiveQuizLaunchInputSchema = z.object({
  lessonId: z.string().uuid(),
  durationSec: z.number().int().min(LIVE_LIMITS.quizSecondsMin).max(LIVE_LIMITS.quizSecondsMax),
});
export type LiveQuizLaunchInput = z.infer<typeof LiveQuizLaunchInputSchema>;

export const LiveQuizPaperSchema = z.object({
  launchId: z.string().uuid(),
  liveClassId: z.string().uuid(),
  liveClassTitle: z.string(),
  title: z.string(),
  passPercent: z.number().int(),
  closesAt: z.string().datetime(),
  closed: z.boolean(),
  serverNow: z.string().datetime(),
  questions: z.array(
    z.object({
      id: z.string().uuid(),
      text: z.string(),
      allowMultiple: z.boolean(),
      options: z.array(z.object({ id: z.string().uuid(), text: z.string() })),
    }),
  ),
  /** My submission, if any (full review only once the quiz has closed). */
  result: z
    .object({
      attemptId: z.string().uuid(),
      scorePercent: z.number().int(),
      passed: z.boolean(),
      passPercent: z.number().int(),
      createdAt: z.string().datetime(),
      questions: z.array(
        z.object({
          questionId: z.string().uuid(),
          correct: z.boolean(),
          selectedOptionIds: z.array(z.string().uuid()),
          correctOptionIds: z.array(z.string().uuid()),
          explanation: z.string().nullable(),
        }),
      ),
    })
    .nullable(),
  watermark: z.object({ displayName: z.string(), userRef: z.string(), sessionRef: z.string() }),
});
export type LiveQuizPaper = z.infer<typeof LiveQuizPaperSchema>;

export const LiveQuizResultsSchema = z.object({
  launchId: z.string().uuid(),
  title: z.string(),
  closesAt: z.string().datetime(),
  closed: z.boolean(),
  passPercent: z.number().int(),
  rows: z.array(
    z.object({
      userId: z.string().uuid(),
      displayName: z.string(),
      scorePercent: z.number().int(),
      passed: z.boolean(),
      submittedAt: z.string().datetime(),
    }),
  ),
  averageScore: z.number().int().nullable(),
});
export type LiveQuizResults = z.infer<typeof LiveQuizResultsSchema>;

// ---- Attendance report ------------------------------------------------------------------

export const LiveAttendanceRowSchema = z.object({
  userId: z.string().uuid(),
  displayName: z.string(),
  firstJoinAt: z.string().datetime().nullable(),
  lastLeaveAt: z.string().datetime().nullable(),
  durationSec: z.number().int(),
  percent: z.number().int(),
  present: z.boolean(),
  /** Live quizzes in this class: score per launch (null = not submitted). */
  quizScores: z.array(z.number().int().nullable()),
});
export const LiveAttendanceReportSchema = z.object({
  liveClass: LiveClassSummarySchema,
  classDurationSec: z.number().int(),
  enrolledCount: z.number().int(),
  quizzes: z.array(z.object({ launchId: z.string().uuid(), title: z.string(), launchedAt: z.string().datetime() })),
  rows: z.array(LiveAttendanceRowSchema),
});
export type LiveAttendanceReport = z.infer<typeof LiveAttendanceReportSchema>;

/** Cross-tab messages between the classroom and its quiz tab (BroadcastChannel). */
export const LIVE_TAB_CHANNEL = 'elms-live';
export type LiveTabMessage =
  | { type: 'quiz-submitted'; launchId: string; liveClassId: string; scorePercent: number }
  | { type: 'return-to-class'; liveClassId: string };

/** The window name the classroom tab gives itself, so the quiz tab can find and focus it. */
export function liveClassWindowName(liveClassId: string): string {
  return `elms-live-${liveClassId}`;
}
