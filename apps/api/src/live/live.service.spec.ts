import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { type AuthUser } from '../auth/auth-user';
import { type AuditService } from '../audit/audit.service';
import { type CoursePermissions } from '../courses/course-permissions';
import { type PrismaService } from '../prisma/prisma.service';
import { fakeConfig, fakeMail, fakeNotifications } from '../test-utils';
import { LiveAttendanceService } from './live-attendance.service';
import { LiveBus } from './live-bus';
import { LiveService } from './live.service';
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
    zoomMeetingId: null as string | null,
    zoomPassword: null,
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

  const prisma = {
    liveClass: {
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
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => questions.push(data)),
      findMany: jest.fn(async () => []),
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
  const config = fakeConfig({ LIVE_PROVIDER: 'auto', ...overrides });
  const zoom = new ZoomClient(config);
  const bus = new LiveBus();
  const attendance = new LiveAttendanceService(db.prisma);
  const audit = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
  const notifications = fakeNotifications();
  const service = new LiveService(db.prisma, permissions, zoom, bus, attendance, notifications, fakeMail(), audit, config);
  return { db, service, bus, attendance, notifications };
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
    await expect(service.join(learner, CLASS_ID)).resolves.toEqual({ mode: 'MOCK', userName: 'Asha', host: false });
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
