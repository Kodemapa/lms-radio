import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { type AuthUser } from '../auth/auth-user';
import { type AuditService } from '../audit/audit.service';
import { type CoursePermissions } from '../courses/course-permissions';
import { type PrismaService } from '../prisma/prisma.service';
import { fakeConfig, fakeMail, fakeNotifications } from '../test-utils';
import { LiveAttendanceService } from './live-attendance.service';
import { LiveBus } from './live-bus';
import { LiveService } from './live.service';
import { ZoomBookingService } from './zoom-booking.service';
import { parseZoomHosts } from './zoom-hosts';
import { ZoomClient } from './zoom.client';

const learner: AuthUser = { userId: '11111111-1111-4111-8111-111111111111', sessionId: 'sess-learner', role: 'LEARNER' };
const teacher: AuthUser = { userId: '22222222-2222-4222-8222-222222222222', sessionId: 'sess-teacher', role: 'FACULTY' };
const CLASS_ID = '33333333-3333-4333-8333-333333333333';
const LESSON_ID = '44444444-4444-4444-8444-444444444444';
const QUIZ_ID = '55555555-5555-4555-8555-555555555555';
const MIN = 60_000;

interface Segment {
  id: string;
  liveClassId: string;
  userId: string;
  source: 'ZOOM' | 'HEARTBEAT';
  joinedAt: Date;
  leftAt: Date | null;
  participantId: string | null;
}

/** A small in-memory stand-in for the Prisma calls the live services make. */
function makeDb() {
  const cls = {
    id: CLASS_ID,
    courseId: 'course-1',
    lessonId: LESSON_ID as string | null,
    hostId: teacher.userId,
    title: 'CTG review',
    description: null,
    startsAt: new Date(Date.now() - 5 * MIN),
    durationMin: 60,
    status: 'LIVE' as 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED',
    provider: 'MOCK' as 'MOCK' | 'ZOOM',
    format: 'MEETING' as 'MEETING' | 'WEBINAR',
    booking: null as { hostKey: string; zoomUser: string; zoomAccountId: string } | null,
    zoomMeetingId: null as string | null,
    zoomPassword: null as string | null,
    zoomHostId: null as string | null,
    zoomCreatedAt: null as Date | null,
    zoomLink: null as string | null,
    zoomAccountId: null as string | null,
    completionPercent: 50,
    registrationMode: 'OFF' as 'OFF' | 'ENROLLED' | 'OPEN',
    registrationFields: [] as unknown[],
    registrationCapacity: null as number | null,
    registrationClosesAt: null as Date | null,
    startedAt: new Date(Date.now() - 5 * MIN) as Date | null,
    endedAt: null as Date | null,
    cancelledAt: null,
    cancelReason: null,
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    course: { id: 'course-1', title: 'Fetal medicine', slug: 'fetal-medicine', status: 'PUBLISHED', instructorId: teacher.userId },
    lesson: { id: LESSON_ID, title: 'Live: CTG' },
    host: { displayName: 'Dr Rao' },
  };
  const segments: Segment[] = [];
  const attendance = new Map<string, Record<string, unknown>>();
  const progress: Record<string, unknown>[] = [];
  const attempts: Record<string, unknown>[] = [];
  const questions: Record<string, unknown>[] = [];
  const launches: Record<string, unknown>[] = [];
  const registrations: { id: string; liveClassId: string; userId: string; answers: Record<string, unknown>; createdAt: Date }[] = [];
  let enrolled = true;
  let seq = 0;

  const matches = (row: Record<string, unknown>, where: Record<string, unknown> = {}) =>
    Object.entries(where).every(([k, v]) => (v === null ? row[k] === null : typeof v === 'object' && v !== null ? true : row[k] === v));

  const bookings: { liveClassId: string; releasedAt: Date | null }[] = [{ liveClassId: CLASS_ID, releasedAt: null }];
  const prisma = {
    zoomHostBooking: {
      count: jest.fn(async () => 0),
      updateMany: jest.fn(async ({ where, data }: { where: { liveClassId: string; releasedAt: null }; data: { releasedAt: Date } }) => {
        const rows = bookings.filter((b) => b.liveClassId === where.liveClassId && b.releasedAt === null);
        for (const b of rows) b.releasedAt = data.releasedAt;
        return { count: rows.length };
      }),
    },
    liveClass: {
      /** Scheduling: the new class is written over the single in-memory row. */
      create: jest.fn(async ({ data }: { data: Record<string, unknown> & { booking?: { create: Record<string, unknown> } } }) => {
        const { booking, ...rest } = data;
        Object.assign(cls, rest, { status: 'SCHEDULED', booking: booking?.create ?? null });
        return cls;
      }),
      /** Calendar check: which Zoom ids are the LMS's own. */
      findMany: jest.fn(async ({ where }: { where: { zoomMeetingId?: string | { in: string[] }; status?: { in: string[] } } }) => {
        // Webhooks: the classes on this Zoom meeting that are scheduled or live.
        if (typeof where.zoomMeetingId === 'string') {
          return where.zoomMeetingId === cls.zoomMeetingId && (!where.status || where.status.in.includes(cls.status)) ? [cls] : [];
        }
        return where.zoomMeetingId?.in.includes(cls.zoomMeetingId ?? '') ? [{ zoomMeetingId: cls.zoomMeetingId, zoomCreatedAt: cls.zoomCreatedAt }] : [];
      }),
      findUnique: jest.fn(async ({ where, select }: { where: { id?: string; zoomMeetingId?: string }; select?: unknown }) => {
        if (where.id && where.id !== cls.id) return null;
        if (where.zoomMeetingId && where.zoomMeetingId !== cls.zoomMeetingId) return null;
        return select ? { version: cls.version } : cls;
      }),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (data.version) cls.version++;
        return cls;
      }),
      updateMany: jest.fn(async ({ where, data }: { where: { status?: string }; data: Record<string, unknown> }) => {
        if (where.status && cls.status !== where.status) return { count: 0 };
        Object.assign(cls, { ...data, version: cls.version + 1 });
        return { count: 1 };
      }),
    },
    enrollment: {
      count: jest.fn(async () => (enrolled ? 1 : 0)),
      findMany: jest.fn(async () => (enrolled ? [{ userId: learner.userId, user: { id: learner.userId, displayName: 'Asha', email: null } }] : [])),
    },
    user: {
      findUniqueOrThrow: jest.fn(async ({ where }: { where: { id: string } }) => ({ displayName: where.id === teacher.userId ? 'Dr Rao' : 'Asha' })),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ({ id: where.id, role: where.id === teacher.userId ? 'FACULTY' : 'LEARNER' })),
    },
    liveAttendanceSegment: {
      findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        const rows = segments.filter((s) => matches(s as unknown as Record<string, unknown>, where)).sort((a, b) => b.joinedAt.getTime() - a.joinedAt.getTime());
        return rows[0] ?? null;
      }),
      findMany: jest.fn(async ({ where, distinct }: { where: Record<string, unknown>; distinct?: string[] }) => {
        const rows = segments.filter((s) => matches(s as unknown as Record<string, unknown>, where));
        return distinct ? [...new Set(rows.map((r) => r.userId))].map((userId) => ({ userId })) : rows;
      }),
      count: jest.fn(async ({ where }: { where: Record<string, unknown> }) => segments.filter((s) => matches(s as unknown as Record<string, unknown>, where)).length),
      create: jest.fn(async ({ data }: { data: Omit<Segment, "id" | "participantId"> & { participantId?: string | null } }) => {
        const row = { id: `seg-${++seq}`, participantId: null, ...data };
        segments.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Partial<Segment> }) => Object.assign(segments.find((s) => s.id === where.id)!, data)),
      updateMany: jest.fn(async ({ data }: { data: Partial<Segment> }) => {
        for (const s of segments) if (!s.leftAt) Object.assign(s, data);
        return { count: 0 };
      }),
    },
    liveAttendance: {
      upsert: jest.fn(async ({ where, create, update }: { where: { liveClassId_userId: { userId: string } }; create: Record<string, unknown>; update: Record<string, unknown> }) => {
        const key = where.liveClassId_userId.userId;
        attendance.set(key, { ...(attendance.get(key) ?? create), ...update });
      }),
      findMany: jest.fn(async ({ where }: { where: { percent?: { gte: number } } }) =>
        [...attendance.entries()].filter(([, a]) => (a.percent as number) >= (where.percent?.gte ?? 0)).map(([userId]) => ({ userId })),
      ),
      count: jest.fn(async () => 0),
    },
    lessonProgress: {
      upsert: jest.fn(async ({ create }: { create: Record<string, unknown> }) => progress.push(create)),
      updateMany: jest.fn(async () => ({ count: 0 })),
    },
    liveQuestion: {
      count: jest.fn(async () => 0),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        questions.push(data);
        return { id: `question-${++seq}`, ...data };
      }),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => questions.find((q) => q.id === where.id) ?? null),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => Object.assign(questions.find((q) => q.id === where.id)!, data)),
      findMany: jest.fn(async (): Promise<Record<string, unknown>[]> => []),
    },
    liveQuizLaunch: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => launches.find((l) => l.id === where.id) ?? null),
      findFirst: jest.fn(async () => null),
      updateMany: jest.fn(async () => ({ count: 0 })),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `launch-${++seq}`, closedAt: null, ...data };
        launches.push(row);
        return row;
      }),
    },
    lesson: {
      findFirst: jest.fn(async ({ where }: { where: { id: string } }) =>
        where.id === QUIZ_ID ? { id: QUIZ_ID, title: 'Quick check', examMode: false, _count: { questions: 1 } } : where.id === 'exam' ? { id: 'exam', title: 'Exam', examMode: true, _count: { questions: 3 } } : null,
      ),
    },
    quizQuestion: {
      findMany: jest.fn(async () => [
        { id: 'q1', text: 'Normal baseline?', allowMultiple: false, explanation: '110–160', options: [
          { id: 'a', text: '110–160 bpm', isCorrect: true },
          { id: 'b', text: '60–100 bpm', isCorrect: false },
        ] },
      ]),
    },
    liveRegistration: {
      count: jest.fn(async ({ where }: { where: { liveClassId: string; userId?: string } }) =>
        registrations.filter((r) => r.liveClassId === where.liveClassId && (!where.userId || r.userId === where.userId)).length,
      ),
      findUnique: jest.fn(async ({ where }: { where: { liveClassId_userId: { liveClassId: string; userId: string } } }) =>
        registrations.find((r) => r.liveClassId === where.liveClassId_userId.liveClassId && r.userId === where.liveClassId_userId.userId) ?? null,
      ),
      findMany: jest.fn(async ({ where }: { where: { liveClassId: string } }) =>
        registrations
          .filter((r) => r.liveClassId === where.liveClassId)
          .map((r) => ({ ...r, user: { id: r.userId, email: null, displayName: r.userId === learner.userId ? 'Asha' : 'Guest' } })),
      ),
      create: jest.fn(async ({ data }: { data: { liveClassId: string; userId: string; answers: Record<string, unknown> } }) => {
        const row = { id: `reg-${++seq}`, createdAt: new Date(), ...data };
        registrations.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: { answers: Record<string, unknown> } }) =>
        Object.assign(registrations.find((r) => r.id === where.id)!, data),
      ),
      deleteMany: jest.fn(async ({ where }: { where: { liveClassId: string; userId: string } }) => {
        const before = registrations.length;
        registrations.splice(0, registrations.length, ...registrations.filter((r) => !(r.liveClassId === where.liveClassId && r.userId === where.userId)));
        return { count: before - registrations.length };
      }),
    },
    $queryRaw: jest.fn(async () => []),
    $executeRaw: jest.fn(async () => 0),
    quizAttempt: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (attempts.some((a) => a.liveQuizLaunchId === data.liveQuizLaunchId && a.userId === data.userId)) throw Object.assign(new Error('unique'), { code: 'P2002' });
        const row = { id: `attempt-${++seq}`, createdAt: new Date(), ...data };
        attempts.push(row);
        return row;
      }),
      findUnique: jest.fn(async () => null),
      count: jest.fn(async () => 0),
    },
  };

  // Transactions run on the same in-memory tables.
  const withTx = Object.assign(prisma, { $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)) });

  return {
    prisma: withTx as unknown as PrismaService,
    raw: prisma,
    registrations,
    cls,
    segments,
    bookings,
    attendance,
    progress,
    attempts,
    questions,
    launches,
    setEnrolled: (value: boolean) => (enrolled = value),
  };
}

function setup(overrides: Record<string, unknown> = {}) {
  const db = makeDb();
  // The teacher owns the course; everyone else is a learner (enrolled or not).
  const permissions = {
    role: jest.fn(async (user: AuthUser) => (user.userId === teacher.userId ? 'OWNER' : null)),
    assert: jest.fn(async () => ({ course: db.cls.course, role: 'OWNER' })),
    courseIds: jest.fn(async () => null),
  } as unknown as CoursePermissions;
  // The older create mode and any client, unless a test says otherwise (link mode: see below).
  const config = fakeConfig({ LIVE_PROVIDER: 'auto', LIVE_ZOOM_SOURCE: 'create', LIVE_LEARNER_CLIENTS: ['web', 'desktop', 'android', 'ios'], ...overrides });
  const zoom = new ZoomClient(config);
  const bus = new LiveBus();
  const attendance = new LiveAttendanceService(db.prisma);
  const audit = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
  const notifications = fakeNotifications();
  const bookings = new ZoomBookingService(db.prisma, config);
  const service = new LiveService(db.prisma, permissions, zoom, bus, attendance, notifications, fakeMail(), audit, config, bookings);
  return { db, service, bus, attendance, notifications, audit };
}

describe('LiveService: classroom access', () => {
  it('refuses learners who are not enrolled', async () => {
    const { db, service } = setup();
    db.setEnrolled(false);
    await expect(service.classroom(learner, CLASS_ID)).rejects.toThrow(ForbiddenException);
  });

  it('gives course staff the host role and learners the attendee role, with a watermark', async () => {
    const { service } = setup();
    await expect(service.classroom(teacher, CLASS_ID)).resolves.toMatchObject({ role: 'HOST' });
    const data = await service.classroom(learner, CLASS_ID);
    expect(data.role).toBe('ATTENDEE');
    expect(data.watermark).toEqual({ displayName: 'Asha', userRef: learner.userId.slice(0, 8), sessionRef: 'sess-lea' });
  });

  it('lets learners join only once the class is live', async () => {
    const { db, service } = setup();
    db.cls.status = 'SCHEDULED';
    await expect(service.join(learner, CLASS_ID)).rejects.toThrow(ConflictException);
    db.cls.status = 'LIVE';
    await expect(service.join(learner, CLASS_ID)).resolves.toEqual({ mode: 'MOCK', format: 'MEETING', userName: 'Asha', host: false });
    await expect(service.join(teacher, CLASS_ID)).resolves.toMatchObject({ mode: 'MOCK', host: true });
  });

  it('signs Zoom joins with customerKey = user id and never exposes the SDK secret', async () => {
    const { db, service } = setup({
      ZOOM_ACCOUNT_ID: 'a', ZOOM_CLIENT_ID: 'c', ZOOM_CLIENT_SECRET: 's', ZOOM_SDK_KEY: 'sdk-key', ZOOM_SDK_SECRET: 'sdk-secret',
      ZOOM_WEBHOOK_SECRET_TOKEN: 'w', ZOOM_HOST_USER: 'h', ZOOM_SDK_VERSION: '6.10.5',
    });
    Object.assign(db.cls, { provider: 'ZOOM', zoomMeetingId: '123456789', zoomPassword: 'pw' });
    const join = await service.join(learner, CLASS_ID);
    expect(join).toMatchObject({ mode: 'ZOOM', meetingNumber: '123456789', customerKey: learner.userId, zak: null, sdkKey: 'sdk-key', userEmail: '' });
    expect(JSON.stringify(join)).not.toContain('sdk-secret');
  });

  it('signs with the booked host\'s own account, and gives webinar attendees a stand-in email', async () => {
    const hosts = parseZoomHosts({
      ZOOM_HOST_1_USER: 'one@example.org', ZOOM_HOST_1_ACCOUNT_ID: 'acct-1', ZOOM_HOST_1_CLIENT_ID: 'c1', ZOOM_HOST_1_CLIENT_SECRET: 's1',
      ZOOM_HOST_1_SDK_KEY: 'sdk-1', ZOOM_HOST_1_SDK_SECRET: 'sdk-secret-1', ZOOM_HOST_1_WEBHOOK_SECRET_TOKEN: 'w1',
      ZOOM_HOST_2_USER: 'two@example.org', ZOOM_HOST_2_LICENSES: 'webinar', ZOOM_HOST_2_ACCOUNT_ID: 'acct-2', ZOOM_HOST_2_CLIENT_ID: 'c2',
      ZOOM_HOST_2_CLIENT_SECRET: 's2', ZOOM_HOST_2_SDK_KEY: 'sdk-2', ZOOM_HOST_2_SDK_SECRET: 'sdk-secret-2', ZOOM_HOST_2_WEBHOOK_SECRET_TOKEN: 'w2',
    }).hosts;
    const { db, service } = setup({ ZOOM_HOSTS: hosts, ZOOM_SDK_VERSION: '6.10.5', APP_URL: 'https://www.kifs.example' });
    Object.assign(db.cls, { provider: 'ZOOM', format: 'WEBINAR', zoomMeetingId: '555', zoomPassword: 'pw', booking: { hostKey: 'host2', zoomUser: 'two@example.org', zoomAccountId: 'acct-2' } });
    const join = await service.join(learner, CLASS_ID);
    expect(join).toMatchObject({ mode: 'ZOOM', format: 'WEBINAR', sdkKey: 'sdk-2', zak: null });
    expect(join.mode === 'ZOOM' && join.userEmail).toBe(`learner-${learner.userId.replace(/-/g, '').slice(0, 16)}@kifs.example`);
  });

  it('refuses to guess when a booked host is no longer configured', async () => {
    const { db, service } = setup({ ZOOM_HOSTS: [] });
    Object.assign(db.cls, { provider: 'ZOOM', zoomMeetingId: '555', booking: { hostKey: 'host9', zoomUser: 'x@example.org', zoomAccountId: 'gone' } });
    await expect(service.join(learner, CLASS_ID)).rejects.toMatchObject({ response: { code: 'ZOOM_HOST_MISSING', hostKey: 'host9' } });
  });
});

describe('LiveService: Q&A', () => {
  it('stores a question and wakes the classroom', async () => {
    const { db, service, bus } = setup();
    const waiting = bus.wait(CLASS_ID, 5000);
    await service.ask(learner, CLASS_ID, '  What is a sinusoidal pattern?  ');
    await waiting;
    expect(db.questions).toEqual([{ liveClassId: CLASS_ID, userId: learner.userId, text: 'What is a sinusoidal pattern?' }]);
    expect(db.cls.version).toBe(2);
  });

  it('blocks questions about determining fetal sex (PC-PNDT)', async () => {
    const { db, service } = setup();
    await expect(service.ask(learner, CLASS_ID, 'How can I tell if the baby is a boy or a girl on the scan?')).rejects.toThrow(BadRequestException);
    expect(db.questions).toHaveLength(0);
  });

  it('refuses questions after the class ended', async () => {
    const { db, service } = setup();
    db.cls.status = 'ENDED';
    await expect(service.ask(learner, CLASS_ID, 'Late question')).rejects.toThrow(ConflictException);
  });

  it('lets people edit their own message, and wakes the classroom', async () => {
    const { db, service, bus } = setup();
    db.questions.push({ id: 'q-learner', liveClassId: CLASS_ID, userId: learner.userId, text: 'Tpyo' }, { id: 'q-teacher', liveClassId: CLASS_ID, userId: teacher.userId, text: 'Old' });
    const waiting = bus.wait(CLASS_ID, 5000);
    await service.editQuestion(learner, 'q-learner', '  Typo  ');
    await waiting;
    await service.editQuestion(teacher, 'q-teacher', 'New');
    expect(db.questions.map((q) => q.text)).toEqual(['Typo', 'New']);
  });

  it("refuses to edit someone else's message, even for the instructor", async () => {
    const { db, service } = setup();
    db.questions.push({ id: 'q-learner', liveClassId: CLASS_ID, userId: learner.userId, text: 'Mine' }, { id: 'q-teacher', liveClassId: CLASS_ID, userId: teacher.userId, text: 'Theirs' });
    await expect(service.editQuestion(teacher, 'q-learner', 'Changed')).rejects.toThrow(ForbiddenException);
    await expect(service.editQuestion(learner, 'q-teacher', 'Changed')).rejects.toThrow(ForbiddenException);
    expect(db.questions.map((q) => q.text)).toEqual(['Mine', 'Theirs']);
  });

  it('screens edits for PC-PNDT and refuses them after the class ends', async () => {
    const { db, service } = setup();
    db.questions.push({ id: 'q-learner', liveClassId: CLASS_ID, userId: learner.userId, text: 'Mine' });
    await expect(service.editQuestion(learner, 'q-learner', 'How can I tell if the baby is a boy or a girl on the scan?')).rejects.toThrow(BadRequestException);
    db.cls.status = 'ENDED';
    await expect(service.editQuestion(learner, 'q-learner', 'Late')).rejects.toThrow(ConflictException);
    expect(db.questions[0]!.text).toBe('Mine');
  });

  it("notifies learners of the instructor's question, but not of a learner's", async () => {
    const { service, notifications } = setup();
    await service.ask(learner, CLASS_ID, 'What is variability?');
    expect(notifications.notify).not.toHaveBeenCalled();
    await service.ask(teacher, CLASS_ID, 'What does this trace show?');
    expect(notifications.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: learner.userId,
        kind: 'LIVE_CLASS_STARTED',
        link: `/live/${CLASS_ID}`,
        data: expect.objectContaining({ event: 'QUESTION_ASKED', liveClassId: CLASS_ID, text: 'What does this trace show?' }),
      }),
    );
  });

  it('does not notify before the class is live, and a failed notification does not lose the question', async () => {
    const { db, service, notifications } = setup();
    db.cls.status = 'SCHEDULED';
    await service.ask(teacher, CLASS_ID, 'Read chapter 2 first');
    expect(notifications.notify).not.toHaveBeenCalled();
    db.cls.status = 'LIVE';
    db.raw.enrollment.findMany.mockRejectedValueOnce(new Error('db down'));
    await service.ask(teacher, CLASS_ID, 'Second');
    expect(db.questions).toHaveLength(2);
  });

  it('marks which messages came from the course team', async () => {
    const { db, service } = setup();
    const row = (id: string, userId: string, user: Record<string, unknown>) => ({ id, userId, text: id, createdAt: new Date(), answer: null, answeredAt: null, answeredBy: null, hiddenAt: null, user: { displayName: id, collaborations: [], ...user } });
    db.raw.liveQuestion.findMany.mockResolvedValueOnce([
      row('owner', teacher.userId, { role: 'FACULTY' }),
      row('co-instructor', 'u2', { role: 'FACULTY', collaborations: [{ id: 'c1' }] }),
      row('other-faculty', 'u3', { role: 'FACULTY' }),
      row('learner', learner.userId, { role: 'LEARNER' }),
    ]);
    const state = await service.state(learner, CLASS_ID, null, 0);
    expect(state.questions.map((q) => q.fromHost)).toEqual([true, true, false, false]);
  });

  it('long poll returns at once when the version is already newer', async () => {
    const { service } = setup();
    const started = Date.now();
    const state = await service.state(learner, CLASS_ID, 0, 25_000);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(state.version).toBe(1);
  });
});

describe('LiveService: live quiz', () => {
  it('refuses to launch an exam-mode quiz', async () => {
    const { service } = setup();
    await expect(service.launchQuiz(teacher, CLASS_ID, { lessonId: 'exam', durationSec: 120 })).rejects.toThrow(BadRequestException);
  });

  it('notifies learners when a quiz is launched', async () => {
    const { service, notifications } = setup();
    const launch = await service.launchQuiz(teacher, CLASS_ID, { lessonId: QUIZ_ID, durationSec: 120 });
    expect(notifications.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: learner.userId,
        data: expect.objectContaining({ event: 'QUIZ_LAUNCHED', refId: launch.launchId, text: 'Quick check', closesAt: launch.closesAt }),
      }),
    );
  });

  it('launches, accepts one submission per learner, and completes a passed quiz lesson', async () => {
    const { db, service } = setup();
    const launch = await service.launchQuiz(teacher, CLASS_ID, { lessonId: QUIZ_ID, durationSec: 120 });
    Object.assign(db.launches[0]!, { lesson: { id: QUIZ_ID, title: 'Quick check', courseId: 'course-1', passPercent: 60 }, liveClass: { title: 'CTG review' } });
    const result = await service.submitQuiz(learner, launch.launchId, { q1: ['a'] });
    expect(result).toMatchObject({ scorePercent: 100, passed: true, questions: [] });
    expect(db.attempts[0]).toMatchObject({ liveQuizLaunchId: launch.launchId, lessonId: QUIZ_ID, userId: learner.userId });
    expect(db.progress).toContainEqual(expect.objectContaining({ userId: learner.userId, lessonId: QUIZ_ID }));
    await expect(service.submitQuiz(learner, launch.launchId, { q1: ['a'] })).rejects.toMatchObject({ response: { code: 'ALREADY_SUBMITTED' } });
  });

  it('refuses submissions after the timer and grace period', async () => {
    const { db, service } = setup();
    db.launches.push({
      id: 'old', liveClassId: CLASS_ID, lessonId: QUIZ_ID, closedAt: null, closesAt: new Date(Date.now() - 2 * MIN),
      lesson: { id: QUIZ_ID, title: 'Quick check', courseId: 'course-1', passPercent: 60 }, liveClass: { title: 'CTG review' },
    });
    await expect(service.submitQuiz(learner, 'old', { q1: ['a'] })).rejects.toMatchObject({ response: { code: 'QUIZ_CLOSED' } });
  });

  it('accepts a submission that arrives just after the timer (auto-submit at 0:00)', async () => {
    const { db, service } = setup();
    db.launches.push({
      id: 'just', liveClassId: CLASS_ID, lessonId: QUIZ_ID, closedAt: null, closesAt: new Date(Date.now() - 5_000),
      lesson: { id: QUIZ_ID, title: 'Quick check', courseId: 'course-1', passPercent: 60 }, liveClass: { title: 'CTG review' },
    });
    await expect(service.submitQuiz(learner, 'just', { q1: ['b'] })).resolves.toMatchObject({ scorePercent: 0, passed: false });
  });

  it('hides the questions from someone who opens a closed quiz without having taken it', async () => {
    const { db, service } = setup();
    db.launches.push({
      id: 'closed', liveClassId: CLASS_ID, lessonId: QUIZ_ID, closedAt: new Date(), closesAt: new Date(Date.now() + MIN),
      lesson: { id: QUIZ_ID, title: 'Quick check', courseId: 'course-1', passPercent: 60 }, liveClass: { title: 'CTG review' },
    });
    const paper = await service.quizPaper(learner, 'closed');
    expect(paper.closed).toBe(true);
    expect(paper.questions).toEqual([]);
  });
});

describe('Attendance', () => {
  it('extends a heartbeat segment within the gap and starts a new one after it', async () => {
    const { db, attendance } = setup();
    const t0 = new Date(Date.now() - 4 * MIN);
    await attendance.heartbeat(db.cls, learner.userId, t0);
    await attendance.heartbeat(db.cls, learner.userId, new Date(t0.getTime() + 20_000));
    expect(db.segments).toHaveLength(1);
    await attendance.heartbeat(db.cls, learner.userId, new Date(t0.getTime() + 3 * MIN));
    expect(db.segments).toHaveLength(2);
  });

  it('counts Zoom and heartbeat time once, and completes the lesson at the threshold when the class ends', async () => {
    const { db, attendance } = setup();
    const start = db.cls.startedAt!;
    await attendance.zoomJoined(db.cls, learner.userId, start, 'p1');
    await attendance.heartbeat(db.cls, learner.userId, new Date(start.getTime() + MIN));
    await attendance.zoomLeft(db.cls, learner.userId, new Date(start.getTime() + 3 * MIN), 'p1');
    db.cls.status = 'ENDED';
    db.cls.endedAt = new Date(start.getTime() + 5 * MIN);
    await attendance.finalize(db.cls);
    expect(db.attendance.get(learner.userId)).toMatchObject({ durationSec: 180, percent: 60 });
    // 60% ≥ completionPercent 50: the linked LIVE_CLASS lesson is completed.
    expect(db.progress).toContainEqual(expect.objectContaining({ userId: learner.userId, lessonId: LESSON_ID }));
  });

  it('ignores duplicate Zoom join deliveries', async () => {
    const { db, attendance } = setup();
    await attendance.zoomJoined(db.cls, learner.userId, new Date(), 'p1');
    await attendance.zoomJoined(db.cls, learner.userId, new Date(), 'p1');
    expect(db.segments).toHaveLength(1);
  });
});

describe('Zoom webhooks', () => {
  it('records learners by customer_key and ignores staff and strangers', async () => {
    const { db, service } = setup();
    Object.assign(db.cls, { provider: 'ZOOM', zoomMeetingId: '999' });
    const joined = (customer_key: string) =>
      service.handleZoomEvent('meeting.participant_joined', { object: { id: 999, participant: { customer_key, participant_uuid: `p-${customer_key}`, join_time: new Date().toISOString() } } });
    await joined(learner.userId);
    await joined(teacher.userId);
    await joined('not-a-user-id');
    expect(db.segments.map((s) => s.userId)).toEqual([learner.userId]);
    await service.handleZoomEvent('meeting.participant_left', { object: { id: 999, participant: { customer_key: learner.userId, participant_uuid: `p-${learner.userId}`, leave_time: new Date().toISOString() } } });
    expect(db.segments[0]!.leftAt).toBeInstanceOf(Date);
  });

  it('ends the class when Zoom reports meeting.ended', async () => {
    const { db, service } = setup();
    Object.assign(db.cls, { provider: 'ZOOM', zoomMeetingId: '999' });
    await service.handleZoomEvent('meeting.ended', { object: { id: '999', end_time: new Date().toISOString() } });
    expect(db.cls.status).toBe('ENDED');
  });

  it('handles webinar events like meeting events, and frees the host when it ends', async () => {
    const { db, service } = setup();
    Object.assign(db.cls, { provider: 'ZOOM', format: 'WEBINAR', zoomMeetingId: '888' });
    await service.handleZoomEvent('webinar.participant_joined', { object: { id: 888, participant: { customer_key: learner.userId, participant_uuid: 'w1', join_time: new Date().toISOString() } } });
    expect(db.segments.map((s) => [s.userId, s.source])).toEqual([[learner.userId, 'ZOOM']]);
    await service.handleZoomEvent('webinar.ended', { object: { id: '888', end_time: new Date().toISOString() } });
    expect(db.cls.status).toBe('ENDED');
    expect(db.bookings[0]!.releasedAt).toBeInstanceOf(Date);
  });

  it('ignores other Zoom event kinds', async () => {
    const { db, service } = setup();
    Object.assign(db.cls, { provider: 'ZOOM', zoomMeetingId: '999' });
    await service.handleZoomEvent('recording.completed', { object: { id: '999' } });
    await service.handleZoomEvent('meeting', { object: { id: '999' } });
    expect(db.cls.status).toBe('LIVE');
  });

  it('ignores meetings that are not ours', async () => {
    const { db, service } = setup();
    await service.handleZoomEvent('meeting.ended', { object: { id: '12345' } });
    expect(db.cls.status).toBe('LIVE');
  });
});

describe('LiveService: registration (LMS-13)', () => {
  const guest: AuthUser = { userId: '66666666-6666-4666-8666-666666666666', sessionId: 'sess-guest', role: 'LEARNER' };
  const fields = [
    { key: 'hospital', label: 'Hospital', helpText: null, type: 'TEXT', options: [], required: true },
    { key: 'level', label: 'Training level', helpText: null, type: 'SELECT', options: ['Resident', 'Consultant'], required: false },
  ];
  const code = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'OK';
    } catch (error) {
      return ((error as { response?: { code?: string } }).response?.code ?? String(error)) as string;
    }
  };

  it('ENROLLED: an enrolled learner must register before entering the classroom', async () => {
    const { db, service } = setup();
    Object.assign(db.cls, { registrationMode: 'ENROLLED', registrationFields: fields, status: 'SCHEDULED' });
    expect(await code(service.classroom(learner, CLASS_ID))).toBe('REGISTRATION_REQUIRED');
    const info = await service.register(learner, CLASS_ID, { hospital: 'KIMS', level: 'Resident' });
    expect(info.registration?.answers).toEqual({ hospital: 'KIMS', level: 'Resident' });
    expect((await service.classroom(learner, CLASS_ID)).role).toBe('ATTENDEE');
  });

  it('ENROLLED: learners who are not enrolled cannot register', async () => {
    const { db, service } = setup();
    Object.assign(db.cls, { registrationMode: 'ENROLLED', status: 'SCHEDULED' });
    db.setEnrolled(false);
    expect(await code(service.register(learner, CLASS_ID, {}))).toBe('NOT_ENROLLED');
    expect(await code(service.registrationInfo(learner, CLASS_ID))).toBe('NOT_ENROLLED');
  });

  it('OPEN: anyone signed in may register and join without enrolling', async () => {
    const { db, service } = setup();
    Object.assign(db.cls, { registrationMode: 'OPEN', status: 'SCHEDULED' });
    db.setEnrolled(false);
    expect(await code(service.classroom(guest, CLASS_ID))).toBe('REGISTRATION_REQUIRED');
    expect((await service.registrationInfo(guest, CLASS_ID)).block).toBeNull();
    await service.register(guest, CLASS_ID, {});
    expect((await service.classroom(guest, CLASS_ID)).role).toBe('ATTENDEE');
  });

  it('OFF: no registration, enrolled learners go straight in', async () => {
    const { service } = setup();
    expect((await service.classroom(learner, CLASS_ID)).role).toBe('ATTENDEE');
    expect(await code(service.register(learner, CLASS_ID, {}))).toBe('NOT_REQUIRED');
  });

  it('checks answers: required fields, choices and PC-PNDT', async () => {
    const { db, service } = setup();
    Object.assign(db.cls, { registrationMode: 'ENROLLED', registrationFields: fields, status: 'SCHEDULED' });
    await expect(service.register(learner, CLASS_ID, { level: 'Resident' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.register(learner, CLASS_ID, { hospital: 'KIMS', level: 'Professor' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.register(learner, CLASS_ID, { hospital: 'Can you tell the sex of the baby?' })).rejects.toBeInstanceOf(BadRequestException);
    expect(db.registrations).toHaveLength(0);
  });

  it('enforces the seat limit, but registrants may still edit their answers', async () => {
    const { db, service } = setup();
    Object.assign(db.cls, { registrationMode: 'OPEN', registrationFields: fields, registrationCapacity: 1, status: 'SCHEDULED' });
    await service.register(learner, CLASS_ID, { hospital: 'KIMS' });
    expect(await code(service.register(guest, CLASS_ID, { hospital: 'AIIMS' }))).toBe('FULL');
    expect((await service.registrationInfo(guest, CLASS_ID)).seatsLeft).toBe(0);
    const edited = await service.register(learner, CLASS_ID, { hospital: 'NIMHANS' });
    expect(edited.registration?.answers).toEqual({ hospital: 'NIMHANS' });
    expect(db.registrations).toHaveLength(1);
  });

  it('closes registration at the deadline', async () => {
    const { db, service } = setup();
    Object.assign(db.cls, { registrationMode: 'OPEN', status: 'SCHEDULED', registrationClosesAt: new Date(Date.now() - MIN) });
    expect(await code(service.register(guest, CLASS_ID, {}))).toBe('REGISTRATION_CLOSED');
  });

  it('cancelling frees the seat, but only before the class starts', async () => {
    const { db, service } = setup();
    Object.assign(db.cls, { registrationMode: 'OPEN', status: 'SCHEDULED' });
    await service.register(guest, CLASS_ID, {});
    await service.unregister(guest, CLASS_ID);
    expect(db.registrations).toHaveLength(0);
    await service.register(guest, CLASS_ID, {});
    db.cls.status = 'LIVE';
    expect(await code(service.unregister(guest, CLASS_ID))).toBe('CLASS_LIVE');
    expect(db.registrations).toHaveLength(1);
  });

  it('with registration on, class updates go to registrants, not every enrolled learner', async () => {
    const { db, service, notifications } = setup();
    Object.assign(db.cls, { registrationMode: 'OPEN', status: 'SCHEDULED' });
    await service.register(guest, CLASS_ID, {});
    await service.start(teacher, CLASS_ID);
    const notified = (notifications.notify as jest.Mock).mock.calls.flat().map((n: { userId: string }) => n.userId);
    expect(notified).toEqual([guest.userId]);
  });

  it('staff see registrants with masked emails and whether they are enrolled', async () => {
    const { db, service } = setup();
    Object.assign(db.cls, { registrationMode: 'OPEN', registrationFields: fields, status: 'SCHEDULED' });
    db.setEnrolled(false);
    await service.register(guest, CLASS_ID, { hospital: 'KIMS' });
    const report = await service.registrations(teacher, CLASS_ID);
    expect(report.rows).toEqual([expect.objectContaining({ userId: guest.userId, enrolled: false, answers: { hospital: 'KIMS' } })]);
    await expect(service.registrations(learner, CLASS_ID)).rejects.toBeInstanceOf(ForbiddenException);
  });
});

/**
 * A stand-in for Zoom's API (no network): two host users on one account, each with a calendar of
 * the client's own meetings. Records every call, so tests can prove that nothing the LMS did not
 * create is ever changed.
 */
function fakeZoom() {
  const CREATED_AT = '2026-12-17T08:00:00Z';
  /** Meetings that exist in Zoom, by id: the client's own and any the LMS creates. */
  const meetings = new Map<string, { id: number; host_id: string; created_at: string; start_time?: string; duration?: number; type?: number }>();
  /** Each user's calendar (meeting ids), as GET /users/{user}/meetings lists it. */
  const calendars: Record<string, string[]> = { 'one@example.org': [], 'two@example.org': [] };
  const userIds: Record<string, string> = { 'one@example.org': 'zu-one', 'two@example.org': 'zu-two' };
  const calls: string[] = [];
  let failCalendar: number | null = null;
  let next = 9000;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/oauth/token')) return json({ access_token: 'tok', expires_in: 3600 });
    const method = init?.method ?? 'GET';
    const path = decodeURIComponent(url.pathname.replace('/v2', ''));
    calls.push(`${method} ${path}`);
    const list = path.match(/^\/users\/([^/]+)\/(meetings|webinars)$/);
    if (list && method === 'GET') {
      if (failCalendar) return json({ code: 4711, message: 'Invalid access token, does not contain scopes' }, failCalendar);
      const [, user, kind] = list;
      if (kind === 'webinars') return json({ webinars: [], next_page_token: '' });
      return json({ meetings: (calendars[user!] ?? []).map((id) => meetings.get(id)), next_page_token: '' });
    }
    if (list && method === 'POST') {
      const user = list[1]!;
      const body = JSON.parse(String(init?.body)) as { start_time: string; duration: number };
      const created = { id: ++next, password: 'pw', host_id: userIds[user]!, created_at: CREATED_AT, start_time: body.start_time, duration: body.duration, type: 2 };
      meetings.set(String(created.id), created);
      calendars[user]!.push(String(created.id));
      return json(created, 201);
    }
    const one = path.match(/^\/(meetings|webinars)\/(\d+)(\/status)?$/);
    if (one) {
      const found = meetings.get(one[2]!);
      if (!found) return json({ code: 3001 }, 404);
      if (method === 'GET') return json(found);
      if (method === 'DELETE') meetings.delete(one[2]!);
      return new Response(null, { status: 204 });
    }
    return json({}, 404);
  });

  return {
    meetings,
    calendars,
    calls,
    /** Calls that would change something in Zoom (anything but GET). */
    changes: () => calls.filter((c) => !c.startsWith('GET ')),
    failCalendarWith: (status: number) => (failCalendar = status),
    /** A meeting the client scheduled in Zoom themselves, on `user`. */
    clientMeeting(user: string, id: string, startsAt: Date, durationMin = 60) {
      meetings.set(id, { id: Number(id), host_id: userIds[user]!, created_at: '2026-01-05T09:00:00Z', start_time: startsAt.toISOString().replace(/\.\d{3}Z$/, 'Z'), duration: durationMin, type: 2 });
      calendars[user]!.push(id);
    },
    /** A recurring meeting with no fixed time (Zoom type 3), e.g. a standing team room. */
    floatingMeeting(user: string, id: string) {
      meetings.set(id, { id: Number(id), host_id: userIds[user]!, created_at: '2026-01-05T09:00:00Z', duration: 60, type: 3 });
      calendars[user]!.push(id);
    },
  };
}

describe('Zoom safety: never touch meetings the LMS did not create', () => {
  const hosts = parseZoomHosts({
    ZOOM_ACCOUNT_ID: 'acct', ZOOM_CLIENT_ID: 'c', ZOOM_CLIENT_SECRET: 's', ZOOM_SDK_KEY: 'k', ZOOM_SDK_SECRET: 'ks', ZOOM_WEBHOOK_SECRET_TOKEN: 'w',
    ZOOM_HOST_1_USER: 'one@example.org',
    ZOOM_HOST_2_USER: 'two@example.org',
  }).hosts;
  const env = { LIVE_PROVIDER: 'zoom', ZOOM_HOSTS: hosts, ZOOM_API_BASE_URL: 'https://api.zoom.test/v2', ZOOM_OAUTH_URL: 'https://zoom.test/oauth/token', ZOOM_BOOKING_BUFFER_MIN: 10 };
  const inAWeek = new Date(Date.now() + 7 * 24 * 60 * MIN);
  const input = { title: 'CTG review', startsAt: inAWeek.toISOString(), durationMin: 60 };
  /** Our class, booked on host1, whose Zoom id now belongs to a client's meeting (or never was ours). */
  const bookedOn = (db: ReturnType<typeof makeDb>, extra: Record<string, unknown>) =>
    Object.assign(db.cls, { provider: 'ZOOM', status: 'SCHEDULED', booking: { hostKey: 'host1', zoomUser: 'one@example.org', zoomAccountId: 'acct' }, ...extra });

  afterEach(() => jest.restoreAllMocks());

  it('reads the host\'s Zoom calendar and books another host when the client has a meeting then', async () => {
    const zoom = fakeZoom();
    zoom.clientMeeting('one@example.org', '111', new Date(inAWeek.getTime() + 30 * MIN));
    const { db, service } = setup(env);
    await service.create(teacher, 'course-1', input);
    expect(db.cls.booking).toMatchObject({ hostKey: 'host2' });
    expect(zoom.changes()).toEqual(['POST /users/two@example.org/meetings']);
    // The ownership record is kept with the class.
    expect(db.cls).toMatchObject({ zoomMeetingId: '9001', zoomHostId: 'zu-two', zoomCreatedAt: new Date('2026-12-17T08:00:00Z') });
    expect(zoom.meetings.get('111')).toBeDefined();
  });

  it('keeps the changeover buffer after the client\'s own meeting', async () => {
    const zoom = fakeZoom();
    // Ends 5 minutes before the class: inside the 10-minute buffer.
    zoom.clientMeeting('one@example.org', '111', new Date(inAWeek.getTime() - 65 * MIN));
    zoom.clientMeeting('two@example.org', '222', new Date(inAWeek.getTime() - 65 * MIN));
    const { service } = setup(env);
    await expect(service.create(teacher, 'course-1', input)).rejects.toMatchObject({ response: { code: 'ZOOM_NO_HOST_FREE' } });
    expect(zoom.changes()).toEqual([]);
  });

  it('books nothing when a host\'s calendar cannot be verified', async () => {
    const zoom = fakeZoom();
    zoom.failCalendarWith(403);
    const { service } = setup(env);
    await expect(service.create(teacher, 'course-1', input)).rejects.toMatchObject({ response: { code: 'ZOOM_AVAILABILITY_UNVERIFIED' } });
    expect(zoom.changes()).toEqual([]);
  });

  it('skips a host with a no-fixed-time recurring meeting and books the next one', async () => {
    const zoom = fakeZoom();
    zoom.floatingMeeting('one@example.org', '333');
    const { db, service } = setup(env);
    await service.create(teacher, 'course-1', input);
    expect(db.cls).toMatchObject({ zoomHostId: 'zu-two' });
    expect(zoom.changes()).toEqual(['POST /users/two@example.org/meetings']);
  });

  it('names a no-fixed-time recurring meeting as the reason when no host can be booked', async () => {
    const zoom = fakeZoom();
    zoom.floatingMeeting('one@example.org', '333');
    zoom.floatingMeeting('two@example.org', '444');
    const { service } = setup(env);
    await expect(service.create(teacher, 'course-1', input)).rejects.toMatchObject({ response: { code: 'ZOOM_HOST_RECURRING_NO_TIME' } });
    expect(zoom.changes()).toEqual([]);
  });

  it('does not count the LMS\'s own meeting as a clash when rescheduling on the same host', async () => {
    const zoom = fakeZoom();
    const { db, service } = setup(env);
    await service.create(teacher, 'course-1', input);
    expect(db.cls.booking).toMatchObject({ hostKey: 'host1' });
    db.cls.booking = { ...db.cls.booking!, zoomUser: 'one@example.org', zoomAccountId: 'acct' };
    (db.raw.zoomHostBooking as Record<string, unknown>).update = jest.fn(async () => ({}));
    await service.update(teacher, CLASS_ID, { startsAt: new Date(inAWeek.getTime() + 15 * MIN).toISOString() });
    expect(zoom.changes()).toEqual(['POST /users/one@example.org/meetings', 'PATCH /meetings/9001']);
  });

  it('cancels its own meeting after checking it is still the one it created', async () => {
    const zoom = fakeZoom();
    const { db, service } = setup(env);
    await service.create(teacher, 'course-1', input);
    db.cls.booking = { hostKey: 'host1', zoomUser: 'one@example.org', zoomAccountId: 'acct' };
    await service.cancel(teacher, CLASS_ID, undefined);
    expect(zoom.calls.slice(-2)).toEqual(['GET /meetings/9001', 'DELETE /meetings/9001']);
  });

  it('cancels the class but leaves Zoom alone when the id now belongs to someone else\'s meeting', async () => {
    const zoom = fakeZoom();
    zoom.clientMeeting('one@example.org', '111', inAWeek);
    const { db, service, audit } = setup(env);
    // The LMS recorded another host and creation time for id 111 (a reused Zoom id).
    bookedOn(db, { zoomMeetingId: '111', zoomHostId: 'zu-one', zoomCreatedAt: new Date('2025-03-01T00:00:00Z') });
    await service.cancel(teacher, CLASS_ID, undefined);
    expect(db.raw.liveClass.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'CANCELLED' }) }));
    expect(zoom.changes()).toEqual([]);
    expect(zoom.meetings.get('111')).toBeDefined();
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'live.zoom_not_ours' }));
  });

  it('refuses to reschedule or end a meeting hosted by another Zoom user', async () => {
    const zoom = fakeZoom();
    zoom.clientMeeting('two@example.org', '222', inAWeek);
    const { db, service } = setup(env);
    bookedOn(db, { zoomMeetingId: '222', zoomHostId: 'zu-one', zoomCreatedAt: new Date('2026-01-05T09:00:00Z') });
    await expect(service.update(teacher, CLASS_ID, { title: 'New title' })).rejects.toMatchObject({ response: { code: 'ZOOM_NOT_OURS' } });
    db.cls.status = 'LIVE';
    await service.end(teacher, CLASS_ID);
    expect(db.cls.status).toBe('ENDED');
    expect(zoom.changes()).toEqual([]);
  });

  it('never changes a meeting of a class with no ownership record (it does not even ask Zoom)', async () => {
    const zoom = fakeZoom();
    zoom.clientMeeting('one@example.org', '111', inAWeek);
    const { db, service } = setup(env);
    bookedOn(db, { zoomMeetingId: '111' });
    await expect(service.update(teacher, CLASS_ID, { title: 'New title' })).rejects.toMatchObject({ response: { code: 'ZOOM_NOT_OURS' } });
    await service.cancel(teacher, CLASS_ID, undefined);
    expect(db.raw.liveClass.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'CANCELLED' }) }));
    expect(zoom.calls).toEqual([]);
  });

  it('drops webhook events for meetings that are not ours without writing anything', async () => {
    const { db, service } = setup();
    Object.assign(db.cls, { provider: 'ZOOM', zoomMeetingId: '999' });
    await service.handleZoomEvent('meeting.participant_joined', {
      account_id: 'acct',
      object: { id: 4242, topic: 'Board meeting', participant: { user_name: 'Someone', email: 'someone@example.org', customer_key: learner.userId } },
    });
    await service.handleZoomEvent('meeting.ended', { object: { id: 4242 } });
    const writes = [db.raw.liveClass.update, db.raw.liveClass.updateMany, db.raw.liveAttendanceSegment.create, db.raw.liveAttendance.upsert, db.raw.zoomHostBooking.updateMany];
    for (const write of writes) expect(write).not.toHaveBeenCalled();
    expect(db.segments).toEqual([]);
  });

  it('ignores events about our meeting id sent from a different Zoom account', async () => {
    const { db, service } = setup();
    Object.assign(db.cls, { provider: 'ZOOM', zoomMeetingId: '999', booking: { hostKey: 'host1', zoomUser: 'one@example.org', zoomAccountId: 'acct' } });
    await service.handleZoomEvent('meeting.ended', { account_id: 'another-account', object: { id: '999' } });
    expect(db.cls.status).toBe('LIVE');
    await service.handleZoomEvent('meeting.ended', { account_id: 'acct', object: { id: '999' } });
    expect(db.cls.status).toBe('ENDED');
  });
});

describe('Pasted Zoom links: the LMS only reads Zoom', () => {
  // Two client accounts; the pasted meetings live in the second one.
  const hosts = parseZoomHosts({
    ZOOM_HOST_1_USER: 'one@example.org', ZOOM_HOST_1_LABEL: 'Account A',
    ZOOM_HOST_1_ACCOUNT_ID: 'acct-a', ZOOM_HOST_1_CLIENT_ID: 'ca', ZOOM_HOST_1_CLIENT_SECRET: 'sa', ZOOM_HOST_1_SDK_KEY: 'sdk-a', ZOOM_HOST_1_SDK_SECRET: 'sdks-a', ZOOM_HOST_1_WEBHOOK_SECRET_TOKEN: 'wa',
    ZOOM_HOST_2_USER: 'two@example.org', ZOOM_HOST_2_LABEL: 'Account B',
    ZOOM_HOST_2_ACCOUNT_ID: 'acct-b', ZOOM_HOST_2_CLIENT_ID: 'cb', ZOOM_HOST_2_CLIENT_SECRET: 'sb', ZOOM_HOST_2_SDK_KEY: 'sdk-b', ZOOM_HOST_2_SDK_SECRET: 'sdks-b', ZOOM_HOST_2_WEBHOOK_SECRET_TOKEN: 'wb',
  }).hosts;
  const env = {
    LIVE_PROVIDER: 'zoom',
    LIVE_ZOOM_SOURCE: 'link',
    LIVE_LEARNER_CLIENTS: ['desktop', 'android'],
    ZOOM_HOSTS: hosts,
    ZOOM_API_BASE_URL: 'https://api.zoom.test/v2',
    ZOOM_OAUTH_URL: 'https://zoom.test/oauth/token',
    ZOOM_SDK_VERSION: '3.0.0',
  };
  const inAWeek = new Date(Date.now() + 7 * 24 * 60 * MIN);
  const LINK = 'https://us06web.zoom.us/j/81234567890?pwd=abcdef.1';
  const input = { title: 'CTG review', startsAt: inAWeek.toISOString(), durationMin: 60, zoomLink: LINK };

  /** Zoom with one meeting/webinar in account B. Records every call (method, account, path). */
  function stubZoom(item: { kind: 'meetings' | 'webinars'; body: Record<string, unknown> } | null) {
    const calls: string[] = [];
    let token = '';
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.includes('/oauth/token')) {
        token = new URL(url).searchParams.get('account_id') ?? '';
        return new Response(JSON.stringify({ access_token: `tok-${token}`, expires_in: 3600 }));
      }
      const auth = String((init?.headers as Record<string, string>)?.authorization ?? '');
      const account = auth.replace('Bearer tok-', '');
      const path = url.replace('https://api.zoom.test/v2', '');
      calls.push(`${method} ${account} ${path}`);
      if (method === 'GET' && item && account === 'acct-b' && path === `/${item.kind}/81234567890`) return new Response(JSON.stringify(item.body));
      return new Response(JSON.stringify({ code: 3001, message: 'Meeting does not exist' }), { status: 404 });
    });
    return { calls, writes: () => calls.filter((c) => !c.startsWith('GET ')) };
  }
  const meeting = (extra: Record<string, unknown> = {}): { kind: 'meetings'; body: Record<string, unknown> } => ({
    kind: 'meetings' as const,
    body: { id: 81234567890, topic: 'CTG review (Zoom)', type: 2, start_time: inAWeek.toISOString(), duration: 45, password: 'plain-pass', settings: { approval_type: 2, waiting_room: true }, ...extra },
  });

  afterEach(() => jest.restoreAllMocks());

  it('finds the meeting in whichever account owns it and saves the class (GET only)', async () => {
    const zoom = stubZoom(meeting());
    const { db, service, notifications } = setup(env);
    const saved = await service.create(teacher, 'course-1', input);
    expect(db.cls).toMatchObject({ provider: 'ZOOM', format: 'MEETING', zoomMeetingId: '81234567890', zoomPassword: 'plain-pass', zoomAccountId: 'acct-b', zoomLink: LINK, booking: null });
    expect(saved).toMatchObject({ zoomHost: 'Account B', zoomLink: LINK });
    expect(zoom.writes()).toEqual([]);
    expect(notifications.notify).toHaveBeenCalled();
  });

  it('recognises a webinar link and reads it as a webinar', async () => {
    const zoom = stubZoom({ kind: 'webinars', body: { id: 81234567890, topic: 'Grand round', type: 5, start_time: inAWeek.toISOString(), duration: 90, password: 'w', settings: { approval_type: 2 } } });
    const { db, service } = setup(env);
    await service.create(teacher, 'course-1', input);
    expect(db.cls.format).toBe('WEBINAR');
    expect(zoom.writes()).toEqual([]);
  });

  it('fills the instructor\'s form from Zoom (check link) and flags the waiting room', async () => {
    stubZoom(meeting());
    const { service } = setup(env);
    await expect(service.checkLink(teacher, 'course-1', LINK)).resolves.toMatchObject({
      meetingNumber: '81234567890', format: 'MEETING', topic: 'CTG review (Zoom)', durationMin: 45, account: 'Account B', warnings: ['WAITING_ROOM'], mock: false,
    });
  });

  it.each([
    ['Zoom registration is on', meeting({ settings: { approval_type: 0 } }), 'ZOOM_REGISTRATION_ON'],
    ['only signed-in Zoom users may join', meeting({ settings: { approval_type: 2, meeting_authentication: true } }), 'ZOOM_AUTH_REQUIRED'],
    ['no configured account has it', null, 'ZOOM_LINK_NOT_FOUND'],
  ])('refuses a link when %s, saving nothing', async (_label, item, code) => {
    const zoom = stubZoom(item);
    const { db, service } = setup(env);
    await expect(service.create(teacher, 'course-1', input)).rejects.toMatchObject({ response: { code } });
    expect(db.prisma.liveClass.create).not.toHaveBeenCalled();
    expect(zoom.writes()).toEqual([]);
  });

  it('requires a link with real Zoom, and refuses links that are not Zoom', async () => {
    stubZoom(meeting());
    const { service } = setup(env);
    await expect(service.create(teacher, 'course-1', { ...input, zoomLink: undefined })).rejects.toMatchObject({ response: { code: 'ZOOM_LINK_REQUIRED' } });
    await expect(service.create(teacher, 'course-1', { ...input, zoomLink: 'https://evil.example/j/81234567890' })).rejects.toMatchObject({ response: { code: 'ZOOM_LINK_INVALID' } });
  });

  it('reschedules, ends and cancels without a single call to Zoom', async () => {
    const zoom = stubZoom(meeting());
    const { db, service } = setup(env);
    await service.create(teacher, 'course-1', input);
    zoom.calls.length = 0;
    await service.update(teacher, CLASS_ID, { startsAt: new Date(inAWeek.getTime() + 60 * MIN).toISOString() });
    Object.assign(db.cls, { status: 'LIVE' });
    await service.end(teacher, CLASS_ID);
    Object.assign(db.cls, { status: 'SCHEDULED' });
    await service.cancel(teacher, CLASS_ID, 'Instructor unwell');
    expect(zoom.calls).toEqual([]);
  });

  it('lets learners join only from the desktop or Android app; staff anywhere', async () => {
    stubZoom(meeting());
    const { db, service } = setup(env);
    await service.create(teacher, 'course-1', input);
    Object.assign(db.cls, { status: 'LIVE' });
    await expect(service.join(learner, CLASS_ID, 'web')).rejects.toMatchObject({ response: { code: 'LIVE_APP_REQUIRED' } });
    await expect(service.join(learner, CLASS_ID, 'ios')).rejects.toMatchObject({ response: { code: 'LIVE_APP_REQUIRED' } });
    await expect(service.classroom(learner, CLASS_ID, 'web')).resolves.toMatchObject({ canJoinHere: false });
    await expect(service.classroom(learner, CLASS_ID, 'desktop')).resolves.toMatchObject({ canJoinHere: true });
    // Learners never get the link itself.
    expect((await service.classroom(learner, CLASS_ID, 'desktop')).liveClass.zoomLink).toBeUndefined();

    const join = await service.join(learner, CLASS_ID, 'desktop');
    // Signed with the owning account's Meeting SDK app; nobody joins as host from the LMS.
    expect(join).toMatchObject({ mode: 'ZOOM', sdkKey: 'sdk-b', meetingNumber: '81234567890', password: 'plain-pass', zak: null, customerKey: learner.userId });
    expect(JSON.stringify(join)).not.toContain('sdks-b');
    await expect(service.join(learner, CLASS_ID, 'android')).resolves.toMatchObject({ mode: 'ZOOM' });
    await expect(service.join(teacher, CLASS_ID, 'web')).resolves.toMatchObject({ mode: 'ZOOM', zak: null });
  });

  /** Kinds of notification sent so far (e.g. LIVE_CLASS_STARTED). */
  /** Whether start() set the class LIVE (the fake update doesn't apply data). */
  const openedLive = (db: { prisma: { liveClass: { update: unknown } } }) =>
    (db.prisma.liveClass.update as jest.Mock).mock.calls.some(([arg]: [{ data: { status?: string } }]) => arg.data.status === 'LIVE');
  const sentKinds = (notify: unknown) => (notify as jest.Mock).mock.calls.flatMap((call: { kind: string }[]) => call.map((n) => n.kind));

  it('opens the class only once Zoom reports the meeting started, and tells learners then', async () => {
    const item = meeting({ status: 'waiting' });
    const zoom = stubZoom(item);
    const { db, service, notifications } = setup(env);
    await service.create(teacher, 'course-1', input);
    (notifications.notify as jest.Mock).mockClear();
    zoom.calls.length = 0;

    // The instructor hasn't started it in Zoom yet: the class stays scheduled, nobody is told.
    await expect(service.start(teacher, CLASS_ID)).rejects.toMatchObject({ response: { code: 'ZOOM_MEETING_NOT_STARTED' } });
    expect(openedLive(db)).toBe(false);
    expect(sentKinds(notifications.notify)).not.toContain('LIVE_CLASS_STARTED');

    // Started in the Zoom app: Start class opens it (each Start asks Zoom afresh).
    item.body.status = 'started';
    await service.start(teacher, CLASS_ID);
    expect(openedLive(db)).toBe(true);
    expect(sentKinds(notifications.notify)).toContain('LIVE_CLASS_STARTED');
    // Only reads, in the owning account.
    expect(zoom.calls).toEqual(['GET acct-b /meetings/81234567890', 'GET acct-b /meetings/81234567890']);
    expect(zoom.writes()).toEqual([]);
  });

  it('says so when the meeting behind the link is gone (deleted, or an ended instant meeting)', async () => {
    const item = meeting({ status: 'waiting' });
    const zoom = stubZoom(item);
    const { db, service } = setup(env);
    await service.create(teacher, 'course-1', input);
    jest.restoreAllMocks();
    const gone = stubZoom(null);
    await expect(service.start(teacher, CLASS_ID)).rejects.toMatchObject({ response: { code: 'ZOOM_MEETING_GONE' } });
    expect(openedLive(db)).toBe(false);
    expect([...zoom.writes(), ...gone.writes()]).toEqual([]);
  });

  it('asks before opening when Zoom does not say whether it started; force opens it', async () => {
    stubZoom(meeting()); // no status field (as with some webinars)
    const { db, service } = setup(env);
    await service.create(teacher, 'course-1', input);
    await expect(service.start(teacher, CLASS_ID)).rejects.toMatchObject({ response: { code: 'ZOOM_STATUS_UNKNOWN' } });
    expect(openedLive(db)).toBe(false);
    await service.start(teacher, CLASS_ID, { force: true });
    expect(openedLive(db)).toBe(true);
  });

  it('makes learners wait (no Zoom error) while the meeting is not running, then lets them in', async () => {
    const item = meeting({ status: 'waiting' });
    const zoom = stubZoom(item);
    const { db, service } = setup(env);
    await service.create(teacher, 'course-1', input);
    // Opened in the LMS while the meeting isn't running (e.g. the host left Zoom).
    Object.assign(db.cls, { status: 'LIVE' });
    await expect(service.join(learner, CLASS_ID, 'desktop')).rejects.toMatchObject({ response: { code: 'ZOOM_MEETING_NOT_STARTED' } });
    // Many learners retrying cost one Zoom call per few seconds.
    await expect(service.join(learner, CLASS_ID, 'android')).rejects.toMatchObject({ response: { code: 'ZOOM_MEETING_NOT_STARTED' } });
    expect(zoom.calls.filter((c) => c === 'GET acct-b /meetings/81234567890')).toHaveLength(2); // create + one status read
    jest.useFakeTimers({ now: Date.now() + 11_000, doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval'] });
    try {
      item.body.status = 'started';
      await expect(service.join(learner, CLASS_ID, 'desktop')).resolves.toMatchObject({ mode: 'ZOOM', zak: null });
    } finally {
      jest.useRealTimers();
    }
    expect(zoom.writes()).toEqual([]);
  });

  it('tells learners plainly when the meeting no longer exists', async () => {
    stubZoom(meeting({ status: 'waiting' }));
    const { db, service } = setup(env);
    await service.create(teacher, 'course-1', input);
    Object.assign(db.cls, { status: 'LIVE' });
    jest.restoreAllMocks();
    stubZoom(null);
    await expect(service.join(learner, CLASS_ID, 'desktop')).rejects.toMatchObject({ response: { code: 'ZOOM_MEETING_GONE' } });
  });

  it('warns about instant meetings when the link is checked', async () => {
    stubZoom(meeting({ type: 1, settings: { approval_type: 2 } }));
    const { service } = setup(env);
    await expect(service.checkLink(teacher, 'course-1', LINK)).resolves.toMatchObject({ warnings: ['INSTANT'] });
  });

  it('opens the class from Zoom\'s meeting.started only near its scheduled time', async () => {
    stubZoom(meeting());
    const { db, service } = setup(env);
    await service.create(teacher, 'course-1', input);
    // The class is a week away: a start of the same (recurring) meeting today is not this class.
    await service.handleZoomEvent('meeting.started', { account_id: 'acct-b', object: { id: 81234567890 } });
    expect(db.cls.status).toBe('SCHEDULED');
    Object.assign(db.cls, { startsAt: new Date(Date.now() + 10 * MIN) });
    // Same meeting number from another account: not about this class.
    await service.handleZoomEvent('meeting.started', { account_id: 'acct-a', object: { id: 81234567890 } });
    expect(db.cls.status).toBe('SCHEDULED');
    await service.handleZoomEvent('meeting.started', { account_id: 'acct-b', object: { id: 81234567890 } });
    expect(db.cls.status).toBe('LIVE');
  });
});
