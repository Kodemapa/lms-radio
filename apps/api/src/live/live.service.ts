import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  attendanceWindow,
  findFetalSexDeterminationText,
  LIVE_ATTENDANCE,
  LIVE_LIMITS,
  LIVE_POLL_WAIT_MS,
  LIVE_QUIZ_GRACE_MS,
  type LiveActiveQuiz,
  type LiveAttendanceReport,
  type LiveClassInput,
  type LiveClassList,
  type LiveClassroom,
  type LiveClassroomState,
  type LiveClassSummary,
  type LiveFormat,
  type LiveClient,
  type LiveJoin,
  type LiveRegistrationField,
  type LiveRegistrationInfo,
  type LiveRegistrationsReport,
  LiveRegistrationFieldsSchema,
  maskEmail,
  parseZoomLink,
  registrationBlock,
  seatsLeft,
  validateApplicationAnswers,
  type LiveQuestion,
  type LiveQuizChoices,
  type LiveQuizLaunchInput,
  type LiveQuizPaper,
  type LiveQuizResults,
  type LiveNotificationEvent,
  type NotificationKind,
  type QuizResult,
  type ZoomLinkInfo,
} from '@obgyn/types';
import { type Prisma } from '@prisma/client';
import { ACTIVE_ENROLLMENT } from '../common/enrollment';
import { AuditService } from '../audit/audit.service';
import { type AuthUser } from '../auth/auth-user';
import { LIVE_LESSON } from '../common/soft-delete';
import { zodOrThrow } from '../common/zod';
import { AppConfigService } from '../config/app-config.service';
import { allows, CoursePermissions, type CourseNeed, type CourseRole } from '../courses/course-permissions';
import { DEFAULT_PASS_PERCENT, gradeQuiz } from '../learning/grading';
import { MailService } from '../mail/mail.service';
import { liveClassEmail, liveRegistrationEmail } from '../mail/templates';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { LiveAttendanceService } from './live-attendance.service';
import { LiveBus } from './live-bus';
import { type CalendarCheck, SlotTaken, ZoomBookingService } from './zoom-booking.service';
import { type ZoomHostConfig } from './zoom-hosts';
import { type LinkedMeetingStatus, type LinkedZoomMeeting, type OwnedZoomMeeting, type ZoomMeeting, ZoomCalendarUnknownError, ZoomClient, ZoomNotOursError } from './zoom.client';

/** A long-poll re-reads the class version this often (changes made by another API process). */
const RECHECK_MS = 3_000;
/** One question per learner per this many ms (keeps the panel readable). */
const QUESTION_COOLDOWN_MS = 5_000;
/** Longest question or quiz title quoted in a notification. */
const NOTIFICATION_TEXT_MAX = 140;
/** Learner list: classes that ended up to this long ago. */
const PAST_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** Zoom's meeting.started opens a scheduled class only if it starts within this of now. */
const START_MATCH_MS = 2 * 60 * 60 * 1000;
/** A class may be scheduled at most this far in the past (clock skew, "start now"). */
const SCHEDULE_PAST_TOLERANCE_MS = 5 * 60 * 1000;

const CLASS_INCLUDE = {
  course: { select: { id: true, title: true, slug: true, status: true, instructorId: true } },
  lesson: { select: { id: true, title: true } },
  host: { select: { displayName: true } },
  booking: { select: { hostKey: true, zoomUser: true, zoomAccountId: true } },
} satisfies Prisma.LiveClassInclude;
type ClassRow = Prisma.LiveClassGetPayload<{ include: typeof CLASS_INCLUDE }>;

interface ClassAccess {
  cls: ClassRow;
  /** Course role, or null for an enrolled learner. */
  role: CourseRole | null;
}

/** A class's registration questions as stored (invalid or old data reads as none). */
export function readRegistrationFields(value: unknown): LiveRegistrationField[] {
  const parsed = LiveRegistrationFieldsSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

/** "1 Dec 2026, 10:00 am IST" for emails (the browser formats in-app times itself). */
export function formatIst(date: Date): string {
  return `${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(date)} IST`;
}

/**
 * Live classes: scheduling (Zoom meetings), the classroom (join, real-time Q&A, live
 * quizzes, attendance) and reports. Staff = the course team (CoursePermissions); learners
 * must be enrolled in the (published) course.
 */
@Injectable()
export class LiveService {
  private readonly logger = new Logger(LiveService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: CoursePermissions,
    private readonly zoom: ZoomClient,
    private readonly bus: LiveBus,
    private readonly attendance: LiveAttendanceService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly config: AppConfigService,
    private readonly bookings: ZoomBookingService,
  ) {}

  // ---- Access ---------------------------------------------------------------------------

  private async load(id: string): Promise<ClassRow> {
    const cls = await this.prisma.liveClass.findUnique({ where: { id }, include: CLASS_INCLUDE });
    if (!cls) throw new NotFoundException();
    return cls;
  }

  /** Staff with `need`, or 403. */
  private async asStaff(user: AuthUser, id: string, need: CourseNeed): Promise<ClassAccess> {
    const cls = await this.load(id);
    const role = await this.permissions.role(user, cls.course);
    if (!allows(role, need)) throw new ForbiddenException();
    return { cls, role };
  }

  /**
   * Course staff, or a learner allowed into the class of a published course:
   * - registration OFF: enrolled in the course;
   * - ENROLLED: enrolled and registered;
   * - OPEN: registered (enrolment not needed).
   * 403 REGISTRATION_REQUIRED sends the browser to the registration form.
   */
  private async asMember(user: AuthUser, id: string): Promise<ClassAccess> {
    const cls = await this.load(id);
    const role = await this.permissions.role(user, cls.course);
    if (role) return { cls, role };
    if (cls.course.status !== 'PUBLISHED') throw new NotFoundException();
    if (cls.registrationMode !== 'OPEN') {
      const enrolled = await this.prisma.enrollment.count({ where: { userId: user.userId, courseId: cls.courseId, ...ACTIVE_ENROLLMENT } });
      if (!enrolled) throw new ForbiddenException({ code: 'NOT_ENROLLED', courseSlug: cls.course.slug });
    }
    if (cls.registrationMode !== 'OFF') {
      const registered = await this.prisma.liveRegistration.count({ where: { liveClassId: id, userId: user.userId } });
      if (!registered) throw new ForbiddenException({ code: 'REGISTRATION_REQUIRED', liveClassId: id });
    }
    return { cls, role: null };
  }

  private async bump(id: string): Promise<void> {
    await this.prisma.liveClass.update({ where: { id }, data: { version: { increment: 1 } } });
    this.bus.notify(id);
  }

  private summary(cls: ClassRow, extra: Partial<LiveClassSummary> = {}): LiveClassSummary {
    return {
      id: cls.id,
      courseId: cls.courseId,
      courseTitle: cls.course.title,
      courseSlug: cls.course.slug,
      title: cls.title,
      description: cls.description,
      startsAt: cls.startsAt.toISOString(),
      durationMin: cls.durationMin,
      status: cls.status,
      provider: cls.provider,
      format: cls.format,
      lessonId: cls.lessonId,
      lessonTitle: cls.lesson?.title ?? null,
      completionPercent: cls.completionPercent,
      startedAt: cls.startedAt?.toISOString() ?? null,
      endedAt: cls.endedAt?.toISOString() ?? null,
      cancelReason: cls.cancelReason,
      hostName: cls.host?.displayName ?? null,
      registrationMode: cls.registrationMode,
      registrationCapacity: cls.registrationCapacity,
      registrationClosesAt: cls.registrationClosesAt?.toISOString() ?? null,
      ...extra,
    };
  }

  /** Registration settings from the instructor's form (LMS-13), validated and PC-PNDT-screened. */
  private registrationSettings(input: Partial<LiveClassInput>, current?: ClassRow) {
    const fields =
      input.registrationFields === undefined
        ? readRegistrationFields(current?.registrationFields)
        : zodOrThrow(LiveRegistrationFieldsSchema, input.registrationFields);
    for (const field of fields) this.screen([field.label, field.helpText ?? '', ...field.options].join('\n'));
    return {
      registrationMode: input.registrationMode ?? current?.registrationMode ?? 'OFF',
      registrationFields: fields as Prisma.InputJsonValue,
      registrationCapacity: input.registrationCapacity === undefined ? (current?.registrationCapacity ?? null) : input.registrationCapacity,
      registrationClosesAt:
        input.registrationClosesAt === undefined
          ? (current?.registrationClosesAt ?? null)
          : input.registrationClosesAt
            ? new Date(input.registrationClosesAt)
            : null,
    };
  }

  private screen(text: string): void {
    // PC-PNDT (CLAUDE.md rule 1): no questions or answers about determining fetal sex.
    if (findFetalSexDeterminationText(text).length > 0) throw new BadRequestException({ code: 'PCPNDT_BLOCKED' });
  }

  // ---- Zoom hosts --------------------------------------------------------------------------

  /**
   * The Zoom host a class's meeting lives on: the user and account it was created under (as
   * booked), with that account's current credentials. Classes from before host booking use the
   * single configured host.
   */
  private hostFor(cls: ClassRow): ZoomHostConfig {
    const booking = cls.booking;
    if (!booking) {
      const legacy = this.zoom.readyHosts()[0];
      if (!legacy) throw new ServiceUnavailableException({ code: 'ZOOM_NOT_CONFIGURED' });
      return legacy;
    }
    const configured = this.zoom.host(booking.hostKey);
    if (cls.provider === 'MOCK' && configured) return configured;
    const account =
      (configured?.account?.accountId === booking.zoomAccountId ? configured.account : null) ??
      this.zoom.hosts().find((h) => h.account?.accountId === booking.zoomAccountId)?.account ??
      null;
    if (!configured && !account) throw ZoomBookingService.missingHost(booking.hostKey);
    return {
      ...(configured ?? { key: booking.hostKey, label: booking.hostKey, formats: [cls.format], meetingCapacity: null, webinarCapacity: null }),
      user: booking.zoomUser,
      account,
    };
  }

  /** Staff lists: which host the class is booked on (pasted links: which Zoom account). */
  private hostLabel(cls: ClassRow): string | null {
    if (LiveService.linked(cls)) return this.zoom.accounts().find((a) => a.account.accountId === cls.zoomAccountId)?.label ?? null;
    const key = cls.booking?.hostKey;
    return key ? (this.zoom.host(key)?.label ?? key) : null;
  }

  /**
   * The class uses a meeting the instructor created in Zoom (pasted link), or the development
   * mock without a booking. The LMS never writes to Zoom for these: no update, delete or end.
   */
  private static linked(cls: { booking: unknown; zoomLink: string | null }): boolean {
    return !cls.booking || cls.zoomLink !== null;
  }

  /** New classes: pasted Zoom links (default), or the older mode where the LMS creates meetings. */
  private get linkMode(): boolean {
    return (this.config.get('LIVE_ZOOM_SOURCE') ?? 'link') === 'link';
  }

  /** Learners may join only from these clients (staff anywhere). */
  private learnerClients(): LiveClient[] {
    return this.config.get('LIVE_LEARNER_CLIENTS') ?? ['desktop', 'android'];
  }

  /** Staff extras for lists: host/account label and the pasted link. */
  private staffExtras(cls: ClassRow): Partial<LiveClassSummary> {
    return { zoomHost: this.hostLabel(cls), zoomLink: cls.zoomLink };
  }

  /** Read a pasted link: the meeting in one of the configured Zoom accounts (GET only). */
  private async readLink(link: string): Promise<{ link: string; meeting: LinkedZoomMeeting }> {
    const parsed = parseZoomLink(link);
    if (!parsed) throw new BadRequestException({ code: 'ZOOM_LINK_INVALID' });
    return { link: link.trim(), meeting: await this.zoom.findLinkedMeeting(parsed.meetingNumber) };
  }

  /** The class's columns for a pasted meeting. */
  private static linkColumns(link: string, meeting: LinkedZoomMeeting) {
    return {
      zoomLink: link,
      zoomMeetingId: meeting.meetingNumber,
      zoomPassword: meeting.password,
      zoomAccountId: meeting.account.accountId,
      zoomHostId: null,
      zoomCreatedAt: null,
    };
  }

  /** The class's Zoom meeting with the ownership record the LMS kept when it created it. */
  private owned(cls: ClassRow): OwnedZoomMeeting {
    return { id: cls.zoomMeetingId ?? '', hostId: cls.zoomHostId, createdAt: cls.zoomCreatedAt };
  }

  /** Ownership record of a meeting the LMS just created (saved with the class). */
  private static meetingColumns(meeting: ZoomMeeting) {
    return { zoomMeetingId: meeting.id, zoomPassword: meeting.password, zoomHostId: meeting.hostId, zoomCreatedAt: meeting.createdAt };
  }

  /**
   * Real Zoom: before a host is booked, read its own Zoom calendar (GET only) and skip it if
   * anything scheduled outside the LMS overlaps the slot, or if the calendar can't be read.
   */
  private calendarCheck(provider: 'ZOOM' | 'MOCK'): CalendarCheck | undefined {
    if (provider !== 'ZOOM') return undefined;
    return async (host, slot) => {
      try {
        return (await this.zoom.calendarClash(host, slot, this.bookings.bufferMs(), (entries) => this.ourMeetings(entries))) ? 'busy' : 'free';
      } catch (error) {
        if (error instanceof ZoomCalendarUnknownError) {
          this.logger.warn(`Not booking Zoom ${host.key}: its calendar could not be verified (${error.message})`);
          return error.floating ? 'floating' : 'unknown';
        }
        throw error;
      }
    };
  }

  /**
   * Which calendar entries are meetings the LMS created: same Zoom id and the same creation
   * time it recorded (a reused id with another creation time is not ours). Only ids are queried;
   * nothing about the other entries is stored.
   */
  private async ourMeetings(entries: { id: string; createdAt: Date | null }[]): Promise<Set<string>> {
    if (entries.length === 0) return new Set();
    const rows = await this.prisma.liveClass.findMany({
      where: { zoomMeetingId: { in: entries.map((e) => e.id) } },
      select: { zoomMeetingId: true, zoomCreatedAt: true },
    });
    const recorded = new Map(rows.map((r) => [r.zoomMeetingId, r.zoomCreatedAt?.getTime() ?? null]));
    return new Set(entries.filter((e) => e.createdAt && recorded.get(e.id) === e.createdAt.getTime()).map((e) => e.id));
  }

  /** Learners join webinars with a stand-in address (Zoom requires one; we don't share theirs). */
  private webinarEmail(userId: string): string {
    const host = new URL(this.config.get('APP_URL') ?? 'http://localhost').hostname.replace(/^www\./, '');
    const domain = host.includes('.') ? host : 'example.invalid';
    return `learner-${userId.replace(/-/g, '').slice(0, 16)}@${domain}`;
  }

  // ---- Instructor: scheduling -------------------------------------------------------------

  async listForCourse(user: AuthUser, courseId: string): Promise<LiveClassList> {
    await this.permissions.assert(user, courseId, 'view');
    const rows = await this.prisma.liveClass.findMany({
      where: { courseId },
      include: { ...CLASS_INCLUDE, _count: { select: { attendance: true, registrations: true, questions: { where: { answeredAt: null, hiddenAt: null } } } } },
      orderBy: { startsAt: 'desc' },
      take: 200,
    });
    return {
      items: rows.map((r) =>
        this.summary(r, {
          attendeeCount: r._count.attendance,
          openQuestionCount: r._count.questions,
          registrationCount: r._count.registrations,
          registrationFields: readRegistrationFields(r.registrationFields),
          ...this.staffExtras(r),
        }),
      ),
    };
  }

  /** Upcoming and recent classes in every course this person teaches. */
  async listForStaff(user: AuthUser): Promise<LiveClassList> {
    const ids = await this.permissions.courseIds(user, 'view');
    const rows = await this.prisma.liveClass.findMany({
      where: {
        ...(ids ? { courseId: { in: ids } } : {}),
        OR: [{ status: { in: ['SCHEDULED', 'LIVE'] } }, { startsAt: { gte: new Date(Date.now() - PAST_WINDOW_MS) } }],
      },
      include: { ...CLASS_INCLUDE, _count: { select: { attendance: true, registrations: true, questions: { where: { answeredAt: null, hiddenAt: null } } } } },
      orderBy: { startsAt: 'asc' },
      take: 200,
    });
    return {
      items: rows.map((r) =>
        this.summary(r, {
          attendeeCount: r._count.attendance,
          openQuestionCount: r._count.questions,
          registrationCount: r._count.registrations,
          registrationFields: readRegistrationFields(r.registrationFields),
          ...this.staffExtras(r),
        }),
      ),
    };
  }

  private async checkLesson(courseId: string, lessonId: string | null | undefined): Promise<string | null> {
    if (!lessonId) return null;
    const lesson = await this.prisma.lesson.findFirst({ where: { id: lessonId, courseId, ...LIVE_LESSON }, select: { kind: true } });
    if (!lesson) throw new BadRequestException({ code: 'LESSON_NOT_FOUND' });
    if (lesson.kind !== 'LIVE_CLASS') throw new BadRequestException({ code: 'LESSON_NOT_LIVE_CLASS' });
    return lessonId;
  }

  /**
   * "Check link" in the schedule dialog: what Zoom says about the pasted meeting or webinar
   * (title, type, time, owning account), read with GET only. Nothing is saved.
   */
  async checkLink(user: AuthUser, courseId: string, link: string): Promise<ZoomLinkInfo> {
    await this.permissions.assert(user, courseId, 'edit');
    const parsed = parseZoomLink(link);
    if (!parsed) throw new BadRequestException({ code: 'ZOOM_LINK_INVALID' });
    if (this.zoom.provider() === 'MOCK') {
      return { meetingNumber: parsed.meetingNumber, format: parsed.webinarHint ? 'WEBINAR' : 'MEETING', topic: null, startsAt: null, durationMin: null, account: null, warnings: [], mock: true };
    }
    const { meeting } = await this.readLink(link);
    const warnings: ZoomLinkInfo['warnings'] = [];
    if (meeting.instant) warnings.push('INSTANT');
    if (meeting.waitingRoom) warnings.push('WAITING_ROOM');
    if (!meeting.startsAt) warnings.push('NO_FIXED_TIME');
    else if (meeting.startsAt.getTime() + (meeting.durationMin ?? 0) * 60_000 < Date.now()) warnings.push('IN_PAST');
    return {
      meetingNumber: meeting.meetingNumber,
      format: meeting.format,
      topic: meeting.topic,
      startsAt: meeting.startsAt?.toISOString() ?? null,
      durationMin: meeting.durationMin,
      account: meeting.accountLabel,
      warnings,
      mock: false,
    };
  }

  async create(user: AuthUser, courseId: string, input: LiveClassInput): Promise<LiveClassSummary> {
    if (this.linkMode) return this.createFromLink(user, courseId, input);
    await this.permissions.assert(user, courseId, 'edit');
    const startsAt = new Date(input.startsAt);
    if (startsAt.getTime() < Date.now() - SCHEDULE_PAST_TOLERANCE_MS) throw new BadRequestException({ code: 'START_IN_PAST' });
    const title = input.title.trim();
    const description = input.description?.trim() || null;
    this.screen(`${title}\n${description ?? ''}`);
    const lessonId = await this.checkLesson(courseId, input.lessonId);
    // Validate everything before Zoom: a rejected form must not leave a meeting behind.
    const registration = this.registrationSettings(input);
    const provider = this.zoom.provider();
    const format: LiveFormat = input.format ?? 'MEETING';
    const zoomInput = { topic: title, agenda: description, startsAt, durationMin: input.durationMin };
    // A free host licensed for this format, booked for the slot (and the Zoom meeting created on it).
    const { host, result: created } = await this.bookings.book(
      { format, startsAt, durationMin: input.durationMin, expected: registration.registrationCapacity, provider },
      this.zoom.bookableHosts(provider),
      {
        create: async (h): Promise<ZoomMeeting | null> => (provider === 'ZOOM' ? this.zoom.create(h, format, zoomInput) : null),
        save: (tx, h, meeting, slot) =>
          tx.liveClass.create({
            data: {
              courseId,
              lessonId,
              hostId: user.userId,
              title,
              description,
              startsAt,
              durationMin: input.durationMin,
              provider,
              format,
              ...(meeting ? LiveService.meetingColumns(meeting) : {}),
              completionPercent: input.completionPercent ?? LIVE_LIMITS.defaultCompletionPercent,
              ...registration,
              booking: {
                create: { hostKey: h.key, zoomUser: h.user, zoomAccountId: h.account?.accountId ?? 'mock', format, startsAt: slot.startsAt, endsAt: slot.endsAt },
              },
            },
            include: CLASS_INCLUDE,
          }),
        undo: async (h, meeting) => {
          if (meeting) await this.zoom.remove(h, format, meeting);
        },
        checkCalendar: this.calendarCheck(provider),
      },
    );
    await this.audit.log({
      actorId: user.userId,
      action: 'live.schedule',
      resource: 'live_class',
      resourceId: created.id,
      metadata: { courseId, provider, format, zoomHost: host.key },
    });
    await this.tellLearners(created, 'LIVE_CLASS_SCHEDULED');
    return this.summary(created, this.staffExtras(created));
  }

  /**
   * Schedule a class on a meeting or webinar the instructor created in Zoom (pasted link). The
   * LMS reads the meeting (GET) to learn its type, passcode and account, then saves the class
   * and tells the learners. Nothing in Zoom is created, changed or booked.
   */
  private async createFromLink(user: AuthUser, courseId: string, input: LiveClassInput): Promise<LiveClassSummary> {
    await this.permissions.assert(user, courseId, 'edit');
    const startsAt = new Date(input.startsAt);
    if (startsAt.getTime() < Date.now() - SCHEDULE_PAST_TOLERANCE_MS) throw new BadRequestException({ code: 'START_IN_PAST' });
    const title = input.title.trim();
    const description = input.description?.trim() || null;
    this.screen(`${title}\n${description ?? ''}`);
    const lessonId = await this.checkLesson(courseId, input.lessonId);
    const registration = this.registrationSettings(input);
    const provider = this.zoom.provider();
    let format: LiveFormat = input.format ?? 'MEETING';
    let zoom = {};
    if (provider === 'ZOOM') {
      if (!input.zoomLink) throw new BadRequestException({ code: 'ZOOM_LINK_REQUIRED' });
      const { link, meeting } = await this.readLink(input.zoomLink);
      format = meeting.format;
      zoom = LiveService.linkColumns(link, meeting);
    } else if (input.zoomLink) {
      // Development mock: keep the link for display; nothing is checked.
      const parsed = parseZoomLink(input.zoomLink);
      if (!parsed) throw new BadRequestException({ code: 'ZOOM_LINK_INVALID' });
      zoom = { zoomLink: input.zoomLink.trim() };
    }
    const created = await this.prisma.liveClass.create({
      data: {
        courseId,
        lessonId,
        hostId: user.userId,
        title,
        description,
        startsAt,
        durationMin: input.durationMin,
        provider,
        format,
        ...zoom,
        completionPercent: input.completionPercent ?? LIVE_LIMITS.defaultCompletionPercent,
        ...registration,
      },
      include: CLASS_INCLUDE,
    });
    await this.audit.log({
      actorId: user.userId,
      action: 'live.schedule',
      resource: 'live_class',
      resourceId: created.id,
      metadata: { courseId, provider, format, source: 'link' },
    });
    await this.tellLearners(created, 'LIVE_CLASS_SCHEDULED');
    return this.summary(created, this.staffExtras(created));
  }

  async update(user: AuthUser, id: string, input: Partial<LiveClassInput>): Promise<LiveClassSummary> {
    const { cls } = await this.asStaff(user, id, 'edit');
    if (cls.status === 'ENDED' || cls.status === 'CANCELLED') throw new ConflictException({ code: 'CLASS_CLOSED' });
    const startsAt = input.startsAt ? new Date(input.startsAt) : cls.startsAt;
    const timeChanged = startsAt.getTime() !== cls.startsAt.getTime() || (input.durationMin !== undefined && input.durationMin !== cls.durationMin);
    if (cls.status === 'LIVE' && input.startsAt && startsAt.getTime() !== cls.startsAt.getTime()) {
      throw new ConflictException({ code: 'CLASS_LIVE' });
    }
    if (input.startsAt && startsAt.getTime() !== cls.startsAt.getTime() && startsAt.getTime() < Date.now() - SCHEDULE_PAST_TOLERANCE_MS) {
      throw new BadRequestException({ code: 'START_IN_PAST' });
    }
    const title = input.title?.trim() ?? cls.title;
    const description = input.description === undefined ? cls.description : input.description?.trim() || null;
    this.screen(`${title}\n${description ?? ''}`);
    const lessonId = input.lessonId === undefined ? cls.lessonId : await this.checkLesson(cls.courseId, input.lessonId);
    const durationMin = input.durationMin ?? cls.durationMin;
    const registration = this.registrationSettings(input, cls);
    const data = {
      title,
      description,
      startsAt,
      durationMin,
      lessonId,
      completionPercent: input.completionPercent ?? cls.completionPercent,
      ...registration,
      version: { increment: 1 },
    } satisfies Prisma.LiveClassUncheckedUpdateInput;
    const zoomInput = { topic: title, agenda: description, startsAt, durationMin };
    if (LiveService.linked(cls)) {
      // Pasted link: only the LMS record changes. A new link is read from Zoom (GET) first.
      let zoom = {};
      if (input.zoomLink !== undefined && input.zoomLink.trim() !== (cls.zoomLink ?? '')) {
        if (cls.status === 'LIVE') throw new ConflictException({ code: 'CLASS_LIVE' });
        if (cls.provider === 'ZOOM') {
          const { link, meeting } = await this.readLink(input.zoomLink);
          if (meeting.format !== cls.format) throw new BadRequestException({ code: 'ZOOM_FORMAT_CHANGED', format: meeting.format });
          zoom = LiveService.linkColumns(link, meeting);
        } else {
          if (!parseZoomLink(input.zoomLink)) throw new BadRequestException({ code: 'ZOOM_LINK_INVALID' });
          zoom = { zoomLink: input.zoomLink.trim() };
        }
      }
      const saved = await this.prisma.liveClass.update({ where: { id }, data: { ...data, ...zoom }, include: CLASS_INCLUDE });
      this.bus.notify(id);
      await this.audit.log({ actorId: user.userId, action: 'live.update', resource: 'live_class', resourceId: id, metadata: { timeChanged, linkChanged: Object.keys(zoom).length > 0 } });
      if (timeChanged && cls.status === 'SCHEDULED') await this.tellLearners(saved, 'LIVE_CLASS_RESCHEDULED');
      return this.summary(saved, this.staffExtras(saved));
    }
    const updated =
      timeChanged && cls.booking
        ? await this.rebook(cls, zoomInput, data, registration.registrationCapacity)
        : await (async () => {
            if (cls.provider === 'ZOOM' && cls.zoomMeetingId) await this.zoom.update(this.hostFor(cls), cls.format, this.owned(cls), zoomInput);
            return this.prisma.liveClass.update({ where: { id }, data, include: CLASS_INCLUDE });
          })();
    this.bus.notify(id);
    await this.audit.log({ actorId: user.userId, action: 'live.update', resource: 'live_class', resourceId: id, metadata: { timeChanged } });
    if (timeChanged && cls.status === 'SCHEDULED') await this.tellLearners(updated, 'LIVE_CLASS_RESCHEDULED');
    return this.summary(updated, this.staffExtras(updated));
  }

  /**
   * New time for a booked class: keep its host if that host is free then, otherwise move the
   * class to another free, suitable host (a new Zoom meeting there; the old one is deleted).
   * Learners always join through the LMS, so a new meeting number changes nothing for them.
   */
  private async rebook(
    cls: ClassRow,
    zoomInput: { topic: string; agenda: string | null; startsAt: Date; durationMin: number },
    data: Prisma.LiveClassUncheckedUpdateInput,
    expected: number | null,
  ): Promise<ClassRow> {
    const host = this.hostFor(cls);
    const slot = this.bookings.window(zoomInput.startsAt, zoomInput.durationMin);
    const checkCalendar = this.calendarCheck(cls.provider);
    let unverified = false;
    let floating = false;
    const kept = await this.bookings
      .withHostLock(host.key, async () => {
        if (!(await this.bookings.isFree(host.key, slot, cls.id))) return null;
        if (checkCalendar) {
          const calendar = await checkCalendar(host, slot);
          unverified = calendar === 'unknown';
          floating = calendar === 'floating';
          if (calendar !== 'free') return null;
        }
        if (cls.provider === 'ZOOM' && cls.zoomMeetingId) await this.zoom.update(host, cls.format, this.owned(cls), zoomInput);
        return this.prisma.$transaction(async (tx) => {
          await this.bookings.confirmFree(tx, host.key, slot, cls.id);
          await tx.zoomHostBooking.update({ where: { liveClassId: cls.id }, data: { startsAt: slot.startsAt, endsAt: slot.endsAt } });
          return tx.liveClass.update({ where: { id: cls.id }, data, include: CLASS_INCLUDE });
        });
      })
      .catch((error: unknown) => {
        if (error instanceof SlotTaken) return null;
        throw error;
      });
    if (kept && kept !== 'busy') return kept;
    // A live class can't change hosts: its meeting is running.
    if (cls.status === 'LIVE') throw new ConflictException({ code: 'ZOOM_HOST_BUSY' });
    const { result } = await this.bookings.book(
      { format: cls.format, startsAt: zoomInput.startsAt, durationMin: zoomInput.durationMin, expected, provider: cls.provider, liveClassId: cls.id, excludeHostKeys: [host.key], unverified, floating },
      this.zoom.bookableHosts(cls.provider),
      {
        create: async (h): Promise<ZoomMeeting | null> => (cls.provider === 'ZOOM' ? this.zoom.create(h, cls.format, zoomInput) : null),
        save: async (tx, h, meeting, booked) => {
          await tx.zoomHostBooking.update({
            where: { liveClassId: cls.id },
            data: { hostKey: h.key, zoomUser: h.user, zoomAccountId: h.account?.accountId ?? 'mock', startsAt: booked.startsAt, endsAt: booked.endsAt },
          });
          return tx.liveClass.update({
            where: { id: cls.id },
            data: { ...data, ...(meeting ? LiveService.meetingColumns(meeting) : {}) },
            include: CLASS_INCLUDE,
          });
        },
        undo: async (h, meeting) => {
          if (meeting) await this.zoom.remove(h, cls.format, meeting);
        },
        checkCalendar,
      },
    );
    if (cls.provider === 'ZOOM' && cls.zoomMeetingId) {
      await this.zoom.remove(host, cls.format, this.owned(cls)).catch((error: unknown) => this.logger.warn(`Could not delete the old Zoom meeting: ${String(error)}`));
    }
    return result;
  }

  async cancel(user: AuthUser, id: string, reason: string | undefined): Promise<LiveClassSummary> {
    const { cls } = await this.asStaff(user, id, 'edit');
    if (cls.status !== 'SCHEDULED') throw new ConflictException({ code: cls.status === 'LIVE' ? 'CLASS_LIVE' : 'CLASS_CLOSED' });
    if (cls.provider === 'ZOOM' && cls.zoomMeetingId && !LiveService.linked(cls)) {
      // A meeting Zoom says the LMS didn't create is left alone; the class is still cancelled here.
      await this.zoom.remove(this.hostFor(cls), cls.format, this.owned(cls)).catch(async (error: unknown) => {
        if (!(error instanceof ZoomNotOursError)) throw error;
        await this.audit.log({ actorId: user.userId, action: 'live.zoom_not_ours', resource: 'live_class', resourceId: id, metadata: { step: 'cancel' } });
      });
    }
    const cancelledAt = new Date();
    const updated = await this.prisma.liveClass.update({
      where: { id },
      data: { status: 'CANCELLED', cancelledAt, cancelReason: reason?.trim() || null, version: { increment: 1 } },
      include: CLASS_INCLUDE,
    });
    await this.bookings.release(id, cancelledAt);
    this.bus.notify(id);
    await this.audit.log({ actorId: user.userId, action: 'live.cancel', resource: 'live_class', resourceId: id });
    await this.tellLearners(updated, 'LIVE_CLASS_CANCELLED');
    return this.summary(updated);
  }

  /**
   * The instructor opens the class: learners are told and can join. With a pasted link the
   * instructor hosts in their Zoom app; otherwise they become the Zoom host in the LMS.
   */
  async start(user: AuthUser, id: string, opts: { force?: boolean } = {}): Promise<LiveClassSummary> {
    const { cls } = await this.asStaff(user, id, 'edit');
    if (cls.status === 'LIVE') return this.summary(cls);
    if (cls.status !== 'SCHEDULED') throw new ConflictException({ code: 'CLASS_CLOSED' });
    // Pasted link: the instructor starts the meeting in their Zoom app first. The class opens
    // (and learners are told) only once Zoom reports the meeting running.
    if (cls.provider === 'ZOOM' && cls.zoomLink !== null) {
      const status = await this.linkedStatus(cls, true);
      if (status === 'waiting') throw new ConflictException({ code: 'ZOOM_MEETING_NOT_STARTED' });
      if (status === 'gone') throw new ConflictException({ code: 'ZOOM_MEETING_GONE' });
      if (status === 'unknown' && !opts.force) throw new ConflictException({ code: 'ZOOM_STATUS_UNKNOWN' });
    }
    const updated = await this.prisma.liveClass.update({
      where: { id },
      data: { status: 'LIVE', startedAt: new Date(), hostId: user.userId, version: { increment: 1 } },
      include: CLASS_INCLUDE,
    });
    this.bus.notify(id);
    await this.audit.log({ actorId: user.userId, action: 'live.start', resource: 'live_class', resourceId: id });
    await this.tellLearners(updated, 'LIVE_CLASS_STARTED', { email: false });
    return this.summary(updated);
  }

  async end(user: AuthUser, id: string): Promise<LiveClassSummary> {
    const { cls } = await this.asStaff(user, id, 'edit');
    if (cls.status !== 'LIVE') throw new ConflictException({ code: 'CLASS_NOT_LIVE' });
    // Pasted links: the instructor ends the meeting in Zoom; the LMS only closes the class.
    if (cls.provider === 'ZOOM' && cls.zoomMeetingId && !LiveService.linked(cls)) {
      const meetingId = cls.zoomMeetingId;
      await Promise.resolve()
        .then(() => this.zoom.end(this.hostFor(cls), cls.format, { ...this.owned(cls), id: meetingId }))
        .catch((error: unknown) => this.logger.warn(`Could not end Zoom meeting: ${String(error)}`));
    }
    const ended = await this.finish(cls, new Date());
    await this.audit.log({ actorId: user.userId, action: 'live.end', resource: 'live_class', resourceId: id });
    return this.summary(ended);
  }

  /** LIVE → ENDED (by the instructor or Zoom's meeting.ended), then settle attendance. */
  private async finish(cls: ClassRow, endedAt: Date): Promise<ClassRow> {
    const { count } = await this.prisma.liveClass.updateMany({
      where: { id: cls.id, status: 'LIVE' },
      data: { status: 'ENDED', endedAt, version: { increment: 1 } },
    });
    if (count === 0) return this.load(cls.id);
    // The host is free again (classes often end early or a little late).
    await this.bookings.release(cls.id, endedAt);
    await this.prisma.liveQuizLaunch.updateMany({ where: { liveClassId: cls.id, closedAt: null }, data: { closedAt: endedAt } });
    const ended = await this.load(cls.id);
    await this.attendance.finalize(ended);
    this.bus.notify(cls.id);
    return ended;
  }

  /**
   * Who hears about a class: enrolled learners, or, with registration on, the registrants.
   * A new class with registration is still announced to enrolled learners so they can register
   * (an OPEN class reaches everyone else through its shared link and the course page).
   */
  private async audience(cls: ClassRow, kind: NotificationKind) {
    const user = { select: { id: true, email: true, displayName: true } } as const;
    const active = { deletedAt: null, blockedAt: null };
    if (cls.registrationMode !== 'OFF' && kind !== 'LIVE_CLASS_SCHEDULED') {
      return this.prisma.liveRegistration.findMany({ where: { liveClassId: cls.id, user: active }, select: { user } });
    }
    return this.prisma.enrollment.findMany({ where: { courseId: cls.courseId, user: active, ...ACTIVE_ENROLLMENT }, select: { user } });
  }

  /** Bell notification for the class's audience, plus an email for schedule changes. */
  private async tellLearners(cls: ClassRow, kind: NotificationKind, { email = true }: { email?: boolean } = {}): Promise<void> {
    if (cls.course.status !== 'PUBLISHED') return;
    const learners = await this.audience(cls, kind);
    const data = { courseTitle: cls.course.title, classTitle: cls.title, startsAt: cls.startsAt.toISOString() };
    const link = kind === 'LIVE_CLASS_CANCELLED' ? '/account/learning' : `/live/${cls.id}`;
    await this.notifications.notify(...learners.map(({ user }) => ({ userId: user.id, kind, data, link })));
    if (!email || !this.mail.enabled) return;
    const change = kind === 'LIVE_CLASS_SCHEDULED' ? 'SCHEDULED' : kind === 'LIVE_CLASS_RESCHEDULED' ? 'RESCHEDULED' : 'CANCELLED';
    this.mail.sendInBackground(
      learners
        .filter(({ user }) => !!user.email)
        .map(({ user }) => liveClassEmail(user.email!, user.displayName, change, cls.title, cls.course.title, formatIst(cls.startsAt), `/en/live/${cls.id}`)),
    );
  }

  /**
   * The instructor posted a question or launched a quiz: tell the learners (in-app only, no
   * email). Never breaks the action itself.
   */
  private async tellLiveEvent(cls: ClassRow, actorId: string, event: LiveNotificationEvent, detail: { refId: string; text: string; closesAt?: Date }): Promise<void> {
    if (cls.status !== 'LIVE' || cls.course.status !== 'PUBLISHED') return;
    try {
      const learners = await this.audience(cls, 'LIVE_CLASS_STARTED');
      const data: Record<string, string> = {
        event,
        liveClassId: cls.id,
        courseTitle: cls.course.title,
        classTitle: cls.title,
        startsAt: cls.startsAt.toISOString(),
        refId: detail.refId,
        text: detail.text.length > NOTIFICATION_TEXT_MAX ? `${detail.text.slice(0, NOTIFICATION_TEXT_MAX - 1)}…` : detail.text,
        ...(detail.closesAt ? { closesAt: detail.closesAt.toISOString() } : {}),
      };
      await this.notifications.notify(
        ...learners.filter(({ user }) => user.id !== actorId).map(({ user }) => ({ userId: user.id, kind: 'LIVE_CLASS_STARTED' as const, data, link: `/live/${cls.id}` })),
      );
    } catch (error) {
      this.logger.error(`Could not notify learners of ${event} in class ${cls.id}`, error as Error);
    }
  }

  // ---- Learner lists ----------------------------------------------------------------------

  async listForLearner(user: AuthUser): Promise<LiveClassList> {
    const rows = await this.prisma.liveClass.findMany({
      where: {
        course: { status: 'PUBLISHED' },
        // Enrolled in the course, or registered for this class (OPEN classes admit non-enrolled people).
        AND: [
          { OR: [{ course: { enrollments: { some: { userId: user.userId, ...ACTIVE_ENROLLMENT } } } }, { registrations: { some: { userId: user.userId } } }] },
          { OR: [{ status: { in: ['SCHEDULED', 'LIVE'] } }, { startsAt: { gte: new Date(Date.now() - PAST_WINDOW_MS) } }] },
        ],
      },
      include: {
        ...CLASS_INCLUDE,
        attendance: { where: { userId: user.userId }, select: { percent: true } },
        registrations: { where: { userId: user.userId }, select: { id: true } },
      },
      orderBy: { startsAt: 'asc' },
      take: 200,
    });
    return { items: rows.map((r) => this.summary(r, { myPercent: r.attendance[0]?.percent ?? null, registered: r.registrations.length > 0 })) };
  }

  /** Classes linked to a LIVE_CLASS lesson (shown in the lesson player). */
  async listForLesson(user: AuthUser, lessonId: string): Promise<LiveClassList> {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, ...LIVE_LESSON },
      select: { courseId: true, course: { select: { id: true, instructorId: true, status: true } } },
    });
    if (!lesson) throw new NotFoundException();
    const role = await this.permissions.role(user, lesson.course);
    if (!role) {
      const enrolled = await this.prisma.enrollment.count({ where: { userId: user.userId, courseId: lesson.courseId, ...ACTIVE_ENROLLMENT } });
      if (!enrolled || lesson.course.status !== 'PUBLISHED') throw new ForbiddenException({ code: 'NOT_ENROLLED' });
    }
    const rows = await this.prisma.liveClass.findMany({
      where: { lessonId },
      include: {
        ...CLASS_INCLUDE,
        attendance: { where: { userId: user.userId }, select: { percent: true } },
        registrations: { where: { userId: user.userId }, select: { id: true } },
      },
      orderBy: { startsAt: 'asc' },
    });
    return { items: rows.map((r) => this.summary(r, { myPercent: r.attendance[0]?.percent ?? null, registered: r.registrations.length > 0 })) };
  }

  // ---- Registration (LMS-13) ---------------------------------------------------------------

  /**
   * The registration page. OPEN classes can be seen by anyone signed in (a shared webinar
   * link); other classes by enrolled learners and existing registrants. Staff see it too.
   */
  async registrationInfo(user: AuthUser, id: string): Promise<LiveRegistrationInfo> {
    const cls = await this.load(id);
    const role = await this.permissions.role(user, cls.course);
    if (!role && cls.course.status !== 'PUBLISHED') throw new NotFoundException();
    const [enrolled, mine, count] = await Promise.all([
      this.prisma.enrollment.count({ where: { userId: user.userId, courseId: cls.courseId, ...ACTIVE_ENROLLMENT } }),
      this.prisma.liveRegistration.findUnique({ where: { liveClassId_userId: { liveClassId: id, userId: user.userId } } }),
      this.prisma.liveRegistration.count({ where: { liveClassId: id } }),
    ]);
    if (!role && cls.registrationMode !== 'OPEN' && !enrolled && !mine) {
      throw new ForbiddenException({ code: 'NOT_ENROLLED', courseSlug: cls.course.slug });
    }
    const block = registrationBlock(cls, { enrolled: enrolled > 0, registered: !!mine, registeredCount: count, now: new Date() });
    return {
      liveClass: this.summary(cls, { registered: !!mine }),
      fields: readRegistrationFields(cls.registrationFields),
      seatsLeft: seatsLeft(cls.registrationCapacity, count),
      block,
      registration: mine ? { answers: mine.answers as Record<string, string | number>, registeredAt: mine.createdAt.toISOString() } : null,
    };
  }

  /** Register (or update my answers). The class row is locked so two people can't take the last seat. */
  async register(user: AuthUser, id: string, rawAnswers: Record<string, unknown>): Promise<LiveRegistrationInfo> {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "LiveClass" WHERE id = ${id}::uuid FOR UPDATE`;
      const cls = await tx.liveClass.findUnique({ where: { id }, include: CLASS_INCLUDE });
      if (!cls || cls.course.status !== 'PUBLISHED') throw new NotFoundException();
      const [enrolled, mine, count] = await Promise.all([
        tx.enrollment.count({ where: { userId: user.userId, courseId: cls.courseId, ...ACTIVE_ENROLLMENT } }),
        tx.liveRegistration.findUnique({ where: { liveClassId_userId: { liveClassId: id, userId: user.userId } } }),
        tx.liveRegistration.count({ where: { liveClassId: id } }),
      ]);
      const block = registrationBlock(cls, { enrolled: enrolled > 0, registered: !!mine, registeredCount: count, now: new Date() });
      if (block) throw new ConflictException({ code: block, courseSlug: cls.course.slug });
      const checked = validateApplicationAnswers(readRegistrationFields(cls.registrationFields), rawAnswers);
      if (Object.keys(checked.errors).length) throw new BadRequestException({ code: 'INVALID_ANSWERS', errors: checked.errors });
      const answers = checked.answers as Prisma.InputJsonValue;
      if (mine) {
        await tx.liveRegistration.update({ where: { id: mine.id }, data: { answers } });
        return { cls, created: false };
      }
      await tx.liveRegistration.create({ data: { liveClassId: id, userId: user.userId, answers } });
      return { cls, created: true };
    });
    await this.audit.log({
      actorId: user.userId,
      action: result.created ? 'live.register' : 'live.registration_update',
      resource: 'live_class',
      resourceId: id,
    });
    if (result.created && this.mail.enabled) {
      const me = await this.prisma.user.findUniqueOrThrow({ where: { id: user.userId }, select: { email: true, displayName: true } });
      if (me.email) {
        this.mail.sendInBackground([
          liveRegistrationEmail(me.email, me.displayName, result.cls.title, result.cls.course.title, formatIst(result.cls.startsAt), `/en/live/${id}`),
        ]);
      }
    }
    return this.registrationInfo(user, id);
  }

  /** Cancel my registration, up to the moment the class starts (frees the seat). */
  async unregister(user: AuthUser, id: string): Promise<void> {
    const cls = await this.load(id);
    if (cls.status !== 'SCHEDULED') throw new ConflictException({ code: cls.status === 'LIVE' ? 'CLASS_LIVE' : 'CLASS_CLOSED' });
    const { count } = await this.prisma.liveRegistration.deleteMany({ where: { liveClassId: id, userId: user.userId } });
    if (count) await this.audit.log({ actorId: user.userId, action: 'live.unregister', resource: 'live_class', resourceId: id });
  }

  /** Staff: everyone registered, with their answers. Emails are masked, as in the Students tab. */
  async registrations(user: AuthUser, id: string): Promise<LiveRegistrationsReport> {
    const { cls } = await this.asStaff(user, id, 'view');
    const rows = await this.prisma.liveRegistration.findMany({
      where: { liveClassId: id },
      include: { user: { select: { displayName: true, email: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const enrolled = new Set(
      (
        await this.prisma.enrollment.findMany({
          where: { courseId: cls.courseId, userId: { in: rows.map((r) => r.userId) }, ...ACTIVE_ENROLLMENT },
          select: { userId: true },
        })
      ).map((e) => e.userId),
    );
    return {
      liveClass: this.summary(cls, { registrationCount: rows.length }),
      fields: readRegistrationFields(cls.registrationFields),
      rows: rows.map((r) => ({
        userId: r.userId,
        displayName: r.user.displayName,
        email: maskEmail(r.user.email),
        enrolled: enrolled.has(r.userId),
        answers: r.answers as Record<string, string | number>,
        registeredAt: r.createdAt.toISOString(),
      })),
    };
  }

  /** Public: upcoming OPEN classes of a published course, for its course page. */
  async openClassesForCourse(slug: string): Promise<LiveClassList> {
    const now = new Date();
    const rows = await this.prisma.liveClass.findMany({
      where: {
        course: { slug, status: 'PUBLISHED' },
        registrationMode: 'OPEN',
        status: { in: ['SCHEDULED', 'LIVE'] },
        OR: [{ registrationClosesAt: null }, { registrationClosesAt: { gt: now } }],
      },
      include: { ...CLASS_INCLUDE, _count: { select: { registrations: true } } },
      orderBy: { startsAt: 'asc' },
      take: 20,
    });
    return {
      items: rows
        .filter((r) => registrationBlock(r, { enrolled: true, registered: false, registeredCount: r._count.registrations, now }) !== 'REGISTRATION_CLOSED')
        .map((r) => this.summary(r, { registrationCount: r._count.registrations })),
    };
  }

  // ---- Classroom ----------------------------------------------------------------------------

  /** Is a pasted-link class's Zoom meeting running? Read only (GET); see ZoomClient. */
  private async linkedStatus(cls: ClassRow, fresh = false): Promise<LinkedMeetingStatus> {
    const account = this.zoom.accountById(cls.zoomAccountId);
    if (!account) throw new ServiceUnavailableException({ code: 'ZOOM_ACCOUNT_MISSING' });
    if (!cls.zoomMeetingId) throw new ConflictException({ code: 'NO_MEETING' });
    return this.zoom.linkedMeetingStatus(account, cls.format, cls.zoomMeetingId, fresh);
  }

  async classroom(user: AuthUser, id: string, client: LiveClient = 'web'): Promise<LiveClassroom> {
    const { cls, role } = await this.asMember(user, id);
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: user.userId }, select: { displayName: true } });
    const staff = allows(role, 'grade');
    return {
      liveClass: this.summary(cls, allows(role, 'view') ? { zoomLink: cls.zoomLink } : {}),
      role: staff ? 'HOST' : 'ATTENDEE',
      me: { displayName: me.displayName },
      watermark: { displayName: me.displayName, userRef: user.userId.slice(0, 8), sessionRef: user.sessionId.slice(0, 8) },
      canJoinHere: role !== null || this.learnerClients().includes(client),
    };
  }

  /**
   * Join payload for the in-app meeting. Learners can join once the class has started, and
   * only from an app that blocks screenshots and recording (LIVE_LEARNER_CLIENTS; staff anywhere).
   */
  async join(user: AuthUser, id: string, client: LiveClient = 'web'): Promise<LiveJoin> {
    const { cls, role } = await this.asMember(user, id);
    if (role === null && !this.learnerClients().includes(client)) {
      throw new ForbiddenException({ code: 'LIVE_APP_REQUIRED', clients: this.learnerClients() });
    }
    if (cls.status === 'CANCELLED' || cls.status === 'ENDED') throw new ConflictException({ code: 'CLASS_CLOSED' });
    if (cls.status !== 'LIVE') throw new ConflictException({ code: 'CLASS_NOT_LIVE' });
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: user.userId }, select: { displayName: true } });
    const zoomHost = cls.hostId === user.userId && allows(role, 'edit');
    await this.audit.log({ actorId: user.userId, action: 'live.join', resource: 'live_class', resourceId: id, metadata: { host: zoomHost } });
    if (cls.provider === 'MOCK') return { mode: 'MOCK', format: cls.format, userName: me.displayName, host: zoomHost };
    if (!cls.zoomMeetingId) throw new ConflictException({ code: 'NO_MEETING' });
    if (cls.zoomLink !== null) {
      // Pasted link: everyone joins as a participant; the instructor hosts in their Zoom app.
      const account = this.zoom.accountById(cls.zoomAccountId);
      if (!account) throw new ServiceUnavailableException({ code: 'ZOOM_ACCOUNT_MISSING' });
      // Joining before the host has started (or after they ended) only gets a Zoom error, so
      // the classroom waits and retries instead. 'unknown' doesn't block: Zoom decides.
      const status = await this.linkedStatus(cls);
      if (status === 'waiting') throw new ConflictException({ code: 'ZOOM_MEETING_NOT_STARTED' });
      if (status === 'gone') throw new ConflictException({ code: 'ZOOM_MEETING_GONE' });
      const { sdkKey, signature } = this.zoom.accountSignature(account, cls.zoomMeetingId);
      return {
        mode: 'ZOOM',
        format: cls.format,
        sdkKey,
        signature,
        meetingNumber: cls.zoomMeetingId,
        password: cls.zoomPassword ?? '',
        userName: me.displayName.slice(0, 60),
        // Webinars require an email; attendees get a stand-in address (theirs is never sent).
        userEmail: cls.format === 'WEBINAR' ? this.webinarEmail(user.userId) : '',
        zak: null,
        customerKey: user.userId,
        sdkVersion: this.zoom.sdkVersion,
      };
    }
    const host = this.hostFor(cls);
    return {
      mode: 'ZOOM',
      format: cls.format,
      sdkKey: this.zoom.sdkKey(host),
      signature: this.zoom.signature(host, cls.zoomMeetingId, zoomHost),
      meetingNumber: cls.zoomMeetingId,
      password: cls.zoomPassword ?? '',
      userName: me.displayName.slice(0, 60),
      // Participants are identified by customerKey. Meetings need no email; webinars require
      // one, so attendees get a stand-in address (their real one is never sent to Zoom).
      userEmail: cls.format === 'WEBINAR' && !zoomHost ? this.webinarEmail(user.userId) : '',
      zak: zoomHost ? await this.zoom.hostZak(host) : null,
      customerKey: user.userId,
      sdkVersion: this.zoom.sdkVersion,
    };
  }

  /**
   * Everything the classroom shows that changes (status, Q&A, the running quiz). Long poll:
   * waits up to `wait` ms for the version to pass `since`, so changes arrive at once.
   */
  async state(user: AuthUser, id: string, since: number | null, waitMs: number): Promise<LiveClassroomState> {
    const { role } = await this.asMember(user, id);
    const deadline = Date.now() + Math.min(Math.max(waitMs, 0), LIVE_POLL_WAIT_MS);
    if (since !== null) {
      for (;;) {
        const row = await this.prisma.liveClass.findUnique({ where: { id }, select: { version: true } });
        if (!row || row.version !== since || Date.now() >= deadline) break;
        await this.bus.wait(id, Math.min(RECHECK_MS, deadline - Date.now()));
      }
    }
    return this.snapshot(user, await this.load(id), role);
  }

  private async snapshot(user: AuthUser, cls: ClassRow, role: CourseRole | null): Promise<LiveClassroomState> {
    const staff = allows(role, 'grade');
    const now = new Date();
    const [questions, launch, presentCount] = await Promise.all([
      this.prisma.liveQuestion.findMany({
        where: { liveClassId: cls.id, ...(staff ? {} : { OR: [{ hiddenAt: null }, { userId: user.userId }] }) },
        include: {
          user: {
            select: {
              displayName: true,
              role: true,
              collaborations: { where: { courseId: cls.courseId, status: 'ACCEPTED' }, select: { id: true }, take: 1 },
            },
          },
          answeredBy: { select: { displayName: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: 500,
      }),
      this.prisma.liveQuizLaunch.findFirst({
        where: { liveClassId: cls.id, closedAt: null, closesAt: { gt: now } },
        orderBy: { launchedAt: 'desc' },
        include: { lesson: { select: { id: true, title: true, _count: { select: { questions: { where: { atSec: null } } } } } } },
      }),
      staff ? this.attendance.presentCount(cls.id, now) : Promise.resolve(undefined),
    ]);
    let activeQuiz: LiveActiveQuiz | null = null;
    if (launch) {
      const [mine, submissions] = await Promise.all([
        this.prisma.quizAttempt.count({ where: { liveQuizLaunchId: launch.id, userId: user.userId } }),
        staff ? this.prisma.quizAttempt.count({ where: { liveQuizLaunchId: launch.id } }) : Promise.resolve(undefined),
      ]);
      activeQuiz = {
        launchId: launch.id,
        lessonId: launch.lessonId,
        title: launch.lesson.title,
        questionCount: launch.lesson._count.questions,
        launchedAt: launch.launchedAt.toISOString(),
        closesAt: launch.closesAt.toISOString(),
        submitted: mine > 0,
        ...(submissions !== undefined ? { submissions } : {}),
      };
    }
    return {
      version: cls.version,
      status: cls.status,
      startsAt: cls.startsAt.toISOString(),
      startedAt: cls.startedAt?.toISOString() ?? null,
      endedAt: cls.endedAt?.toISOString() ?? null,
      serverNow: now.toISOString(),
      questions: questions.map(
        (q): LiveQuestion => ({
          id: q.id,
          text: q.text,
          askedBy: q.user.displayName,
          mine: q.userId === user.userId,
          // Same rule as CoursePermissions.role: owner, admin, or an accepted co-instructor.
          fromHost: q.userId === cls.course.instructorId || q.user.role === 'ADMIN' || (q.user.role === 'FACULTY' && q.user.collaborations.length > 0),
          createdAt: q.createdAt.toISOString(),
          answer: q.answer,
          answeredBy: q.answeredBy?.displayName ?? null,
          answeredAt: q.answeredAt?.toISOString() ?? null,
          hidden: !!q.hiddenAt,
        }),
      ),
      activeQuiz,
      ...(presentCount !== undefined ? { presentCount } : {}),
    };
  }

  /** The classroom tab, while the learner is in the meeting. Staff aren't counted. */
  async heartbeat(user: AuthUser, id: string, inMeeting: boolean): Promise<{ status: string; version: number }> {
    const { cls, role } = await this.asMember(user, id);
    if (inMeeting && cls.status === 'LIVE' && !role) await this.attendance.heartbeat(cls, user.userId);
    return { status: cls.status, version: cls.version };
  }

  async leave(user: AuthUser, id: string): Promise<void> {
    const { cls, role } = await this.asMember(user, id);
    if (cls.status === 'LIVE' && !role) await this.attendance.leave(cls, user.userId);
  }

  /**
   * Development mock meeting only: the browser reports join / leave the way Zoom's
   * webhooks would, so the webhook attendance path can be tested without Zoom.
   */
  async mockMeetingEvent(user: AuthUser, id: string, event: 'joined' | 'left'): Promise<void> {
    const { cls, role } = await this.asMember(user, id);
    if (cls.provider !== 'MOCK' || this.config.isProduction) throw new ForbiddenException();
    if (cls.status !== 'LIVE' || role) return;
    const participantId = `mock-${user.sessionId}`;
    if (event === 'joined') await this.attendance.zoomJoined(cls, user.userId, new Date(), participantId);
    else await this.attendance.zoomLeft(cls, user.userId, new Date(), participantId);
  }

  // ---- Q&A ----------------------------------------------------------------------------------

  async ask(user: AuthUser, id: string, text: string): Promise<void> {
    const { cls, role } = await this.asMember(user, id);
    if (cls.status === 'ENDED' || cls.status === 'CANCELLED') throw new ConflictException({ code: 'CLASS_CLOSED' });
    const clean = text.trim();
    if (!clean) throw new BadRequestException();
    this.screen(clean);
    const recent = await this.prisma.liveQuestion.count({
      where: { liveClassId: id, userId: user.userId, createdAt: { gt: new Date(Date.now() - QUESTION_COOLDOWN_MS) } },
    });
    if (recent > 0) throw new ConflictException({ code: 'TOO_FAST' });
    const question = await this.prisma.liveQuestion.create({ data: { liveClassId: id, userId: user.userId, text: clean } });
    await this.bump(id);
    if (role) await this.tellLiveEvent(cls, user.userId, 'QUESTION_ASKED', { refId: question.id, text: clean });
  }

  /** Anyone in the class (learner or course team) may correct their own message until the class ends. */
  async editQuestion(user: AuthUser, questionId: string, text: string): Promise<void> {
    const question = await this.prisma.liveQuestion.findUnique({ where: { id: questionId }, select: { liveClassId: true, userId: true } });
    if (!question) throw new NotFoundException();
    const { cls } = await this.asMember(user, question.liveClassId);
    if (question.userId !== user.userId) throw new ForbiddenException();
    if (cls.status === 'ENDED' || cls.status === 'CANCELLED') throw new ConflictException({ code: 'CLASS_CLOSED' });
    const clean = text.trim();
    if (!clean) throw new BadRequestException();
    this.screen(clean);
    await this.prisma.liveQuestion.update({ where: { id: questionId }, data: { text: clean } });
    await this.audit.log({ actorId: user.userId, action: 'live.question.edit', resource: 'live_question', resourceId: questionId });
    await this.bump(question.liveClassId);
  }

  async answer(user: AuthUser, questionId: string, answer: string): Promise<void> {
    const question = await this.prisma.liveQuestion.findUnique({ where: { id: questionId }, select: { liveClassId: true } });
    if (!question) throw new NotFoundException();
    await this.asStaff(user, question.liveClassId, 'grade');
    const clean = answer.trim();
    this.screen(clean);
    await this.prisma.liveQuestion.update({
      where: { id: questionId },
      data: { answer: clean, answeredById: user.userId, answeredAt: new Date() },
    });
    await this.bump(question.liveClassId);
  }

  async hide(user: AuthUser, questionId: string, hidden: boolean): Promise<void> {
    const question = await this.prisma.liveQuestion.findUnique({ where: { id: questionId }, select: { liveClassId: true } });
    if (!question) throw new NotFoundException();
    await this.asStaff(user, question.liveClassId, 'grade');
    await this.prisma.liveQuestion.update({ where: { id: questionId }, data: { hiddenAt: hidden ? new Date() : null } });
    await this.audit.log({ actorId: user.userId, action: hidden ? 'live.question.hide' : 'live.question.unhide', resource: 'live_question', resourceId: questionId });
    await this.bump(question.liveClassId);
  }

  // ---- Live quiz ----------------------------------------------------------------------------

  /** The course's practice quizzes (exams have their own sitting rules) and its chapters. */
  async quizChoices(user: AuthUser, id: string): Promise<LiveQuizChoices> {
    const { cls } = await this.asStaff(user, id, 'edit');
    const [lessons, chapters] = await Promise.all([
      this.prisma.lesson.findMany({
        where: { courseId: cls.courseId, kind: 'QUIZ', examMode: false, ...LIVE_LESSON },
        orderBy: [{ chapter: { position: 'asc' } }, { position: 'asc' }],
        select: { id: true, title: true, passPercent: true, chapter: { select: { title: true } }, _count: { select: { questions: { where: { atSec: null } } } } },
      }),
      this.prisma.chapter.findMany({ where: { courseId: cls.courseId, deletedAt: null }, orderBy: { position: 'asc' }, select: { id: true, title: true } }),
    ]);
    return {
      quizzes: lessons.map((l) => ({
        lessonId: l.id,
        title: l.title,
        chapterTitle: l.chapter.title,
        questionCount: l._count.questions,
        passPercent: l.passPercent ?? DEFAULT_PASS_PERCENT,
      })),
      chapters,
    };
  }

  async launchQuiz(user: AuthUser, id: string, input: LiveQuizLaunchInput): Promise<LiveActiveQuiz> {
    const { cls } = await this.asStaff(user, id, 'edit');
    if (cls.status !== 'LIVE') throw new ConflictException({ code: 'CLASS_NOT_LIVE' });
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: input.lessonId, courseId: cls.courseId, kind: 'QUIZ', ...LIVE_LESSON },
      select: { id: true, title: true, examMode: true, _count: { select: { questions: { where: { atSec: null } } } } },
    });
    if (!lesson) throw new BadRequestException({ code: 'QUIZ_NOT_FOUND' });
    if (lesson.examMode) throw new BadRequestException({ code: 'QUIZ_IS_EXAM' });
    if (lesson._count.questions === 0) throw new BadRequestException({ code: 'QUIZ_EMPTY' });
    const now = new Date();
    // One quiz at a time: launching another closes the previous one.
    await this.prisma.liveQuizLaunch.updateMany({ where: { liveClassId: id, closedAt: null }, data: { closedAt: now } });
    const launch = await this.prisma.liveQuizLaunch.create({
      data: { liveClassId: id, lessonId: lesson.id, launchedById: user.userId, launchedAt: now, closesAt: new Date(now.getTime() + input.durationSec * 1000) },
    });
    await this.audit.log({ actorId: user.userId, action: 'live.quiz.launch', resource: 'live_class', resourceId: id, metadata: { lessonId: lesson.id, launchId: launch.id } });
    await this.bump(id);
    await this.tellLiveEvent(cls, user.userId, 'QUIZ_LAUNCHED', { refId: launch.id, text: lesson.title, closesAt: launch.closesAt });
    return {
      launchId: launch.id,
      lessonId: lesson.id,
      title: lesson.title,
      questionCount: lesson._count.questions,
      launchedAt: launch.launchedAt.toISOString(),
      closesAt: launch.closesAt.toISOString(),
      submitted: false,
      submissions: 0,
    };
  }

  async closeQuiz(user: AuthUser, launchId: string): Promise<void> {
    const launch = await this.prisma.liveQuizLaunch.findUnique({ where: { id: launchId }, select: { liveClassId: true, closedAt: true } });
    if (!launch) throw new NotFoundException();
    await this.asStaff(user, launch.liveClassId, 'edit');
    if (!launch.closedAt) await this.prisma.liveQuizLaunch.update({ where: { id: launchId }, data: { closedAt: new Date() } });
    await this.bump(launch.liveClassId);
  }

  private launchDeadline(launch: { closesAt: Date; closedAt: Date | null }): Date {
    return launch.closedAt && launch.closedAt < launch.closesAt ? launch.closedAt : launch.closesAt;
  }

  async quizResults(user: AuthUser, launchId: string): Promise<LiveQuizResults> {
    const launch = await this.prisma.liveQuizLaunch.findUnique({
      where: { id: launchId },
      include: {
        lesson: { select: { title: true, passPercent: true } },
        attempts: { include: { user: { select: { displayName: true } } }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!launch) throw new NotFoundException();
    await this.asStaff(user, launch.liveClassId, 'view');
    const scores = launch.attempts.map((a) => a.scorePercent);
    return {
      launchId: launch.id,
      title: launch.lesson.title,
      closesAt: launch.closesAt.toISOString(),
      closed: this.launchDeadline(launch) <= new Date(),
      passPercent: launch.lesson.passPercent ?? DEFAULT_PASS_PERCENT,
      rows: launch.attempts.map((a) => ({
        userId: a.userId,
        displayName: a.user.displayName,
        scorePercent: a.scorePercent,
        passed: a.passed,
        submittedAt: a.createdAt.toISOString(),
      })),
      averageScore: scores.length ? Math.round(scores.reduce((x, y) => x + y, 0) / scores.length) : null,
    };
  }

  private async launchForMember(user: AuthUser, launchId: string) {
    const launch = await this.prisma.liveQuizLaunch.findUnique({
      where: { id: launchId },
      include: {
        lesson: { select: { id: true, title: true, courseId: true, passPercent: true } },
        liveClass: { select: { title: true } },
      },
    });
    if (!launch) throw new NotFoundException();
    const access = await this.asMember(user, launch.liveClassId);
    return { launch, ...access };
  }

  /** The quiz tab: questions without answers; my result once submitted (full review after it closes). */
  async quizPaper(user: AuthUser, launchId: string): Promise<LiveQuizPaper> {
    const { launch } = await this.launchForMember(user, launchId);
    const now = new Date();
    const closed = this.launchDeadline(launch) <= now;
    const [questions, attempt, me] = await Promise.all([
      this.prisma.quizQuestion.findMany({
        where: { lessonId: launch.lessonId, atSec: null },
        orderBy: { position: 'asc' },
        include: { options: { orderBy: { position: 'asc' } } },
      }),
      this.prisma.quizAttempt.findUnique({ where: { liveQuizLaunchId_userId: { liveQuizLaunchId: launchId, userId: user.userId } } }),
      this.prisma.user.findUniqueOrThrow({ where: { id: user.userId }, select: { displayName: true } }),
    ]);
    const passPercent = launch.lesson.passPercent ?? DEFAULT_PASS_PERCENT;
    let result: LiveQuizPaper['result'] = null;
    if (attempt) {
      const graded = gradeQuiz(questions, (attempt.answers ?? {}) as Record<string, string[]>, passPercent);
      result = {
        attemptId: attempt.id,
        scorePercent: attempt.scorePercent,
        passed: attempt.passed,
        passPercent,
        createdAt: attempt.createdAt.toISOString(),
        // Answers stay hidden while classmates are still answering.
        questions: closed ? graded.questions : [],
      };
    }
    return {
      launchId: launch.id,
      liveClassId: launch.liveClassId,
      liveClassTitle: launch.liveClass.title,
      title: launch.lesson.title,
      passPercent,
      closesAt: this.launchDeadline(launch).toISOString(),
      closed,
      serverNow: now.toISOString(),
      // Questions are shown only while the quiz runs (and for review after submitting).
      questions: !closed || attempt
        ? questions.map((q) => ({ id: q.id, text: q.text, allowMultiple: q.allowMultiple, options: q.options.map((o) => ({ id: o.id, text: o.text })) }))
        : [],
      result,
      watermark: { displayName: me.displayName, userRef: user.userId.slice(0, 8), sessionRef: user.sessionId.slice(0, 8) },
    };
  }

  /** One submission per learner per launch, until the timer (plus a short grace) runs out. */
  async submitQuiz(user: AuthUser, launchId: string, answers: Record<string, string[]>): Promise<QuizResult> {
    const { launch, role } = await this.launchForMember(user, launchId);
    if (Date.now() > this.launchDeadline(launch).getTime() + LIVE_QUIZ_GRACE_MS) throw new ConflictException({ code: 'QUIZ_CLOSED' });
    const questions = await this.prisma.quizQuestion.findMany({
      where: { lessonId: launch.lessonId, atSec: null },
      orderBy: { position: 'asc' },
      include: { options: true },
    });
    if (questions.length === 0) throw new ConflictException({ code: 'QUIZ_EMPTY' });
    const clean = Object.fromEntries(Object.entries(answers ?? {}).map(([qid, value]) => [qid, Array.isArray(value) ? value.map(String) : []]));
    const passPercent = launch.lesson.passPercent ?? DEFAULT_PASS_PERCENT;
    const graded = gradeQuiz(questions, clean, passPercent);
    let attemptId: string;
    let createdAt: Date;
    try {
      const attempt = await this.prisma.quizAttempt.create({
        data: {
          userId: user.userId,
          lessonId: launch.lessonId,
          liveQuizLaunchId: launch.id,
          answers: Object.fromEntries(graded.questions.map((q) => [q.questionId, q.selectedOptionIds])),
          scorePercent: graded.scorePercent,
          passed: graded.passed,
        },
      });
      attemptId = attempt.id;
      createdAt = attempt.createdAt;
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException({ code: 'ALREADY_SUBMITTED' });
      throw error;
    }
    // Same rule as the quiz lesson: passing completes it (learners only).
    if (graded.passed && !role) {
      await this.prisma.lessonProgress.upsert({
        where: { userId_lessonId: { userId: user.userId, lessonId: launch.lessonId } },
        create: { userId: user.userId, lessonId: launch.lessonId, courseId: launch.lesson.courseId, completedAt: new Date() },
        update: { completedAt: new Date(), skipped: false },
      });
    }
    await this.bump(launch.liveClassId);
    return { attemptId, passPercent, createdAt: createdAt.toISOString(), scorePercent: graded.scorePercent, passed: graded.passed, questions: [] };
  }

  // ---- Attendance report --------------------------------------------------------------------

  async attendanceReport(user: AuthUser, id: string): Promise<LiveAttendanceReport> {
    const { cls } = await this.asStaff(user, id, 'view');
    const now = new Date();
    const window = attendanceWindow(cls, now);
    const [rows, enrolments, launches] = await Promise.all([
      this.prisma.liveAttendance.findMany({ where: { liveClassId: id }, include: { user: { select: { displayName: true } } } }),
      this.prisma.enrollment.findMany({ where: { courseId: cls.courseId, ...ACTIVE_ENROLLMENT }, select: { userId: true, user: { select: { displayName: true } } } }),
      this.prisma.liveQuizLaunch.findMany({
        where: { liveClassId: id },
        orderBy: { launchedAt: 'asc' },
        include: { lesson: { select: { title: true } }, attempts: { select: { userId: true, scorePercent: true } } },
      }),
    ]);
    const byUser = new Map(rows.map((r) => [r.userId, r]));
    const names = new Map(enrolments.map((e) => [e.userId, e.user.displayName]));
    for (const r of rows) names.set(r.userId, r.user.displayName);
    const gapMs = LIVE_ATTENDANCE.heartbeatGapSec * 1000;
    const report = [...names.entries()].map(([userId, displayName]) => {
      const a = byUser.get(userId);
      return {
        userId,
        displayName,
        firstJoinAt: a?.firstJoinAt.toISOString() ?? null,
        lastLeaveAt: a?.lastLeaveAt?.toISOString() ?? null,
        durationSec: a?.durationSec ?? 0,
        percent: a?.percent ?? 0,
        present: cls.status === 'LIVE' && !!a && !a.lastLeaveAt && now.getTime() - a.lastSeenAt.getTime() <= gapMs,
        quizScores: launches.map((l) => l.attempts.find((x) => x.userId === userId)?.scorePercent ?? null),
      };
    });
    report.sort((x, y) => y.durationSec - x.durationSec || x.displayName.localeCompare(y.displayName));
    return {
      liveClass: this.summary(cls),
      classDurationSec: Math.round((window.end.getTime() - window.start.getTime()) / 1000),
      enrolledCount: enrolments.length,
      quizzes: launches.map((l) => ({ launchId: l.id, title: l.lesson.title, launchedAt: l.launchedAt.toISOString() })),
      rows: report,
    };
  }

  // ---- Zoom webhooks ------------------------------------------------------------------------

  /**
   * meeting.* and webinar.*: started / ended / participant_joined / participant_left.
   * Participants are matched by customer_key (our user id, set when joining through the LMS);
   * anyone else (e.g. joined from the Zoom app) is ignored.
   */
  /**
   * The class a Zoom event is about. One Zoom meeting (e.g. a recurring one) may serve several
   * classes: "started" opens the scheduled class within START_MATCH_MS of now; every other event
   * goes to the class that is live.
   */
  private async classForEvent(meetingId: string, event: string): Promise<ClassRow | null> {
    const rows = await this.prisma.liveClass.findMany({
      where: { zoomMeetingId: meetingId, status: { in: ['SCHEDULED', 'LIVE'] } },
      include: CLASS_INCLUDE,
      orderBy: { startsAt: 'asc' },
    });
    const live = rows.find((r) => r.status === 'LIVE');
    if (live || event !== 'meeting.started') return live ?? null;
    const now = Date.now();
    const near = rows
      .filter((r) => Math.abs(r.startsAt.getTime() - now) <= START_MATCH_MS)
      .sort((a, b) => Math.abs(a.startsAt.getTime() - now) - Math.abs(b.startsAt.getTime() - now));
    return near[0] ?? null;
  }

  async handleZoomEvent(fullEvent: string, payload: unknown): Promise<void> {
    const [kind, action] = fullEvent.split('.', 2);
    if ((kind !== 'meeting' && kind !== 'webinar') || !action) return;
    const event = `meeting.${action}`;
    const object = (payload as { object?: Record<string, unknown> } | null)?.object;
    const meetingId = object?.id !== undefined ? String(object.id) : null;
    if (!meetingId) return;
    const cls = await this.classForEvent(meetingId, event);
    // Not one of our classes: the event (and any participant details in it) is dropped unread.
    if (!cls) return;
    // An event from another Zoom account than the one the class's meeting belongs to is not about it.
    const accountId = (payload as { account_id?: unknown } | null)?.account_id;
    const classAccount = cls.zoomAccountId ?? cls.booking?.zoomAccountId ?? null;
    if (classAccount && cls.provider === 'ZOOM' && typeof accountId === 'string' && accountId !== classAccount) return;
    const time = (value: unknown) => {
      const date = typeof value === 'string' ? new Date(value) : null;
      return date && !Number.isNaN(date.getTime()) ? date : new Date();
    };

    if (event === 'meeting.started') {
      const { count } = await this.prisma.liveClass.updateMany({
        where: { id: cls.id, status: 'SCHEDULED' },
        data: { status: 'LIVE', startedAt: time(object?.start_time), version: { increment: 1 } },
      });
      if (count) this.bus.notify(cls.id);
      return;
    }
    if (event === 'meeting.ended') {
      if (cls.status === 'LIVE') await this.finish(cls, time(object?.end_time));
      return;
    }
    if (event !== 'meeting.participant_joined' && event !== 'meeting.participant_left') return;
    const participant = object?.participant as Record<string, unknown> | undefined;
    const userId = typeof participant?.customer_key === 'string' ? participant.customer_key : '';
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return;
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
    if (!user) return;
    // Staff aren't learners: their time isn't attendance.
    const role = await this.permissions.role({ userId: user.id, role: user.role, sessionId: '' }, cls.course);
    if (role) return;
    const participantId = typeof participant?.participant_uuid === 'string' ? participant.participant_uuid : null;
    if (event === 'meeting.participant_joined') await this.attendance.zoomJoined(cls, userId, time(participant?.join_time), participantId);
    else await this.attendance.zoomLeft(cls, userId, time(participant?.leave_time), participantId);
  }
}
