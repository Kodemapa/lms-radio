import { type LiveClassInput } from '@obgyn/types';
import { type AuditService } from '../src/audit/audit.service';
import { type AuthUser } from '../src/auth/auth-user';
import { type Env } from '../src/config/env.schema';
import { CoursePermissions } from '../src/courses/course-permissions';
import { LiveAttendanceService } from '../src/live/live-attendance.service';
import { LiveBus } from '../src/live/live-bus';
import { LiveService } from '../src/live/live.service';
import { ZoomBookingService } from '../src/live/zoom-booking.service';
import { MemoryZoomCoordination } from '../src/live/zoom-coordination';
import { parseZoomHosts } from '../src/live/zoom-hosts';
import { ZoomClient } from '../src/live/zoom.client';
import { PrismaService } from '../src/prisma/prisma.service';
import { fakeConfig, fakeMail, fakeNotifications } from '../src/test-utils';

/**
 * Zoom host booking against the local Postgres (DATABASE_URL in apps/api/.env): allocation,
 * licences, overlaps, concurrency (Redis-style locks and the Postgres advisory lock),
 * rescheduling, release. Everything carries a run prefix and is deleted afterwards.
 */
const RUN = `zh${Date.now().toString(36)}`;
const MIN = 60_000;

/** Three hosts without credentials: the mock provider books them as production would. */
const mockHostEnv = parseZoomHosts({
  ZOOM_HOST_1_USER: 'one@example.test',
  ZOOM_HOST_2_USER: 'two@example.test',
  ZOOM_HOST_3_USER: 'three@example.test',
  ZOOM_HOST_3_LICENSES: 'meeting,webinar',
  ZOOM_HOST_3_WEBINAR_CAPACITY: '500',
}).hosts;

/** The same three hosts on two real (stubbed) accounts: host1 + host2 share one, host3 has its own. */
const zoomHostEnv = parseZoomHosts({
  ZOOM_ACCOUNT_ID: 'acct-shared',
  ZOOM_CLIENT_ID: 'client-shared',
  ZOOM_CLIENT_SECRET: 'secret-shared',
  ZOOM_SDK_KEY: 'sdk-shared',
  ZOOM_SDK_SECRET: 'sdk-secret-shared',
  ZOOM_WEBHOOK_SECRET_TOKEN: 'hook-shared',
  ZOOM_HOST_1_USER: 'one@example.test',
  ZOOM_HOST_2_USER: 'two@example.test',
  ZOOM_HOST_3_USER: 'three@example.test',
  ZOOM_HOST_3_LICENSES: 'meeting,webinar',
  ZOOM_HOST_3_ACCOUNT_ID: 'acct-3',
  ZOOM_HOST_3_CLIENT_ID: 'client-3',
  ZOOM_HOST_3_CLIENT_SECRET: 'secret-3',
  ZOOM_HOST_3_SDK_KEY: 'sdk-3',
  ZOOM_HOST_3_SDK_SECRET: 'sdk-secret-3',
  ZOOM_HOST_3_WEBHOOK_SECRET_TOKEN: 'hook-3',
}).hosts;

describe('Zoom host booking (e2e, database)', () => {
  const prisma = new PrismaService();
  let teacher: AuthUser;
  let courseId = '';
  let categoryId = '';
  // A random far-future day per run, so leftovers of another run can never clash.
  const day = new Date(Date.UTC(2031, 0, 1) + Math.floor(Math.random() * 3000) * 24 * 60 * MIN);
  const at = (hours: number, minutes = 0) => new Date(day.getTime() + hours * 60 * MIN + minutes * MIN).toISOString();

  const build = (overrides: Partial<Env>, store = new MemoryZoomCoordination()) => {
    const config = fakeConfig({ LIVE_PROVIDER: 'auto', LIVE_ZOOM_SOURCE: 'create', LIVE_LEARNER_CLIENTS: ['web', 'desktop', 'android', 'ios'], ZOOM_BOOKING_BUFFER_MIN: 10, ZOOM_SDK_VERSION: '6.10.5', APP_URL: 'https://lms.example.test', ...overrides });
    const zoom = new ZoomClient(config, store);
    const bookings = new ZoomBookingService(prisma, config, store);
    const audit = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
    const service = new LiveService(prisma, new CoursePermissions(prisma), zoom, new LiveBus(), new LiveAttendanceService(prisma), fakeNotifications(), fakeMail(), audit, config, bookings);
    return { service, bookings, zoom };
  };
  const input = (startsAt: string, extra: Partial<LiveClassInput> = {}): LiveClassInput => ({ title: `${RUN} class`, startsAt, durationMin: 60, ...extra });
  const hostOf = async (id: string) => (await prisma.zoomHostBooking.findUnique({ where: { liveClassId: id } }))?.hostKey;
  const code = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'OK';
    } catch (error) {
      return ((error as { response?: { code?: string } }).response?.code ?? String(error)) as string;
    }
  };

  beforeAll(async () => {
    const user = await prisma.user.create({ data: { email: `${RUN}-teacher@example.test`, displayName: `${RUN} teacher`, role: 'FACULTY' } });
    teacher = { userId: user.id, sessionId: 's', role: 'FACULTY' };
    categoryId = (await prisma.category.create({ data: { slug: `${RUN}-cat`, name: `${RUN} Category` } })).id;
    courseId = (
      await prisma.course.create({
        data: { slug: `${RUN}-course`, title: 'Live CTG rounds', shortDescription: 'Weekly CTG case reviews.', learnings: [], categoryId, isFree: true, instructorId: user.id, status: 'DRAFT' },
      })
    ).id;
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await prisma.liveClass.deleteMany({ where: { courseId } });
  });

  afterAll(async () => {
    await prisma.liveClass.deleteMany({ where: { courseId } });
    await prisma.course.deleteMany({ where: { id: courseId } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await prisma.user.deleteMany({ where: { email: { startsWith: RUN } } });
    await prisma.$disconnect();
  });

  it('gives overlapping meetings different hosts (meeting-only hosts first) and refuses a fourth', async () => {
    const { service } = build({ ZOOM_HOSTS: mockHostEnv });
    const a = await service.create(teacher, courseId, input(at(10)));
    const b = await service.create(teacher, courseId, input(at(10, 30)));
    const c = await service.create(teacher, courseId, input(at(10, 45)));
    expect([await hostOf(a.id), await hostOf(b.id), await hostOf(c.id)]).toEqual(['host1', 'host2', 'host3']);
    expect(a).toMatchObject({ provider: 'MOCK', format: 'MEETING', zoomHost: 'Zoom host 1' });
    expect(await code(service.create(teacher, courseId, input(at(10, 15))))).toBe('ZOOM_NO_HOST_FREE');
    // Later the same day every host is free again.
    expect(await hostOf((await service.create(teacher, courseId, input(at(14)))).id)).toBe('host1');
  });

  it('books webinars only on webinar-licensed hosts that are big enough', async () => {
    const { service } = build({ ZOOM_HOSTS: mockHostEnv });
    const webinar = await service.create(teacher, courseId, input(at(9), { format: 'WEBINAR', registrationMode: 'OPEN', registrationCapacity: 400 }));
    expect(webinar.format).toBe('WEBINAR');
    expect(await hostOf(webinar.id)).toBe('host3');
    expect(await code(service.create(teacher, courseId, input(at(9), { format: 'WEBINAR' })))).toBe('ZOOM_NO_HOST_FREE');
    expect(await code(service.create(teacher, courseId, input(at(15), { format: 'WEBINAR', registrationMode: 'OPEN', registrationCapacity: 900 })))).toBe('ZOOM_NO_SUITABLE_HOST');
    // A meeting at the webinar's time still finds a meeting host.
    expect(await hostOf((await service.create(teacher, courseId, input(at(9)))).id)).toBe('host1');
  });

  it('keeps the changeover buffer after each class', async () => {
    const { service } = build({ ZOOM_HOSTS: [mockHostEnv[0]!] });
    await service.create(teacher, courseId, input(at(8)));
    // 09:00 is the scheduled end, inside the 10-minute buffer.
    expect(await code(service.create(teacher, courseId, input(at(9))))).toBe('ZOOM_NO_HOST_FREE');
    expect(await code(service.create(teacher, courseId, input(at(9, 10))))).toBe('OK');
  });

  it('never double-books a host when requests arrive together', async () => {
    const { service } = build({ ZOOM_HOSTS: mockHostEnv });
    const results = await Promise.all(Array.from({ length: 6 }, () => code(service.create(teacher, courseId, input(at(11))))));
    expect(results.filter((r) => r === 'OK')).toHaveLength(3);
    expect(results.filter((r) => r === 'ZOOM_NO_HOST_FREE')).toHaveLength(3);
    const hosts = (await prisma.zoomHostBooking.findMany({ where: { liveClass: { courseId } } })).map((b) => b.hostKey).sort();
    expect(hosts).toEqual(['host1', 'host2', 'host3']);
  });

  it('still never double-books across API processes without Redis (Postgres advisory lock)', async () => {
    // Two "processes", each with its own memory store: their locks don't see each other.
    const one = build({ ZOOM_HOSTS: [mockHostEnv[0]!] }, new MemoryZoomCoordination());
    const two = build({ ZOOM_HOSTS: [mockHostEnv[0]!] }, new MemoryZoomCoordination());
    const results = await Promise.all([
      ...Array.from({ length: 3 }, () => code(one.service.create(teacher, courseId, input(at(12))))),
      ...Array.from({ length: 3 }, () => code(two.service.create(teacher, courseId, input(at(12))))),
    ]);
    expect(results.filter((r) => r === 'OK')).toHaveLength(1);
    expect(await prisma.zoomHostBooking.count({ where: { liveClass: { courseId }, releasedAt: null } })).toBe(1);
  });

  it('reschedules on the same host when free, moves to another host when not, and refuses when none is free', async () => {
    const { service } = build({ ZOOM_HOSTS: mockHostEnv.slice(0, 2) });
    const a = await service.create(teacher, courseId, input(at(13))); // host1
    const b = await service.create(teacher, courseId, input(at(16))); // host1 (free then)
    expect([await hostOf(a.id), await hostOf(b.id)]).toEqual(['host1', 'host1']);
    // b moves to 13:30: host1 is busy with a, so b moves to host2.
    const moved = await service.update(teacher, b.id, { startsAt: at(13, 30) });
    expect(moved.startsAt).toBe(at(13, 30));
    expect(await hostOf(b.id)).toBe('host2');
    // a shifts by 15 minutes: host1 is still free for it.
    await service.update(teacher, a.id, { startsAt: at(13, 15) });
    expect(await hostOf(a.id)).toBe('host1');
    expect((await prisma.zoomHostBooking.findUnique({ where: { liveClassId: a.id } }))?.endsAt.toISOString()).toBe(new Date(Date.parse(at(13, 15)) + 70 * MIN).toISOString());
    // A third class at 13:00 elsewhere, then try to move it into the busy slot.
    const c = await service.create(teacher, courseId, input(at(18)));
    expect(await code(service.update(teacher, c.id, { startsAt: at(13, 30) }))).toBe('ZOOM_NO_HOST_FREE');
    const unchanged = await prisma.liveClass.findUniqueOrThrow({ where: { id: c.id }, include: { booking: true } });
    expect(unchanged.startsAt.toISOString()).toBe(at(18));
    expect(unchanged.booking?.startsAt.toISOString()).toBe(at(18));
  });

  it('frees the host when a class is cancelled or ends', async () => {
    const { service } = build({ ZOOM_HOSTS: [mockHostEnv[0]!] });
    const a = await service.create(teacher, courseId, input(at(17)));
    expect(await code(service.create(teacher, courseId, input(at(17))))).toBe('ZOOM_NO_HOST_FREE');
    await service.cancel(teacher, a.id, 'Clash with exams');
    expect((await prisma.zoomHostBooking.findUnique({ where: { liveClassId: a.id } }))?.releasedAt).toBeInstanceOf(Date);
    const b = await service.create(teacher, courseId, input(at(17)));
    // Ending early frees the rest of the slot.
    await prisma.liveClass.update({ where: { id: b.id }, data: { startsAt: new Date(Date.now() - 5 * MIN) } });
    await prisma.zoomHostBooking.update({ where: { liveClassId: b.id }, data: { startsAt: new Date(Date.now() - 5 * MIN), endsAt: new Date(Date.now() + 65 * MIN) } });
    await service.start(teacher, b.id);
    await service.end(teacher, b.id);
    expect((await prisma.zoomHostBooking.findUnique({ where: { liveClassId: b.id } }))?.releasedAt).toBeInstanceOf(Date);
  });

  it('creates, moves and cancels real Zoom meetings and webinars on each host\'s own account', async () => {
    const calls: string[] = [];
    const made = new Map<string, { id: number; host_id: string; created_at: string }>();
    let id = 7000;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const u = new URL(String(url));
      if (u.pathname.endsWith('/oauth/token')) {
        calls.push(`token ${u.searchParams.get('account_id')}`);
        return new Response(JSON.stringify({ access_token: `tok-${u.searchParams.get('account_id')}`, expires_in: 3600 }));
      }
      const auth = ((init?.headers ?? {}) as Record<string, string>).authorization;
      const method = init?.method ?? 'GET';
      const path = u.pathname.replace('/v2', '');
      // Calendar reads (empty calendars) are left out of the log; ownership checks are kept.
      if (method === 'GET' && /^\/users\/[^/]+\/(meetings|webinars)$/.test(path)) {
        return new Response(JSON.stringify(path.endsWith('webinars') ? { webinars: [] } : { meetings: [] }));
      }
      calls.push(`${method} ${path} ${auth}`);
      if (method === 'POST') {
        const created = { id: ++id, password: 'pw', host_id: `zu-${path.split('/')[2]}`, created_at: '2026-12-17T08:00:00Z' };
        made.set(String(created.id), created);
        return new Response(JSON.stringify(created), { status: 201 });
      }
      if (method === 'GET') {
        const found = made.get(path.split('/')[2] ?? '');
        return found ? new Response(JSON.stringify(found)) : new Response(null, { status: 404 });
      }
      if (path.endsWith('/token')) return new Response(JSON.stringify({ token: 'zak' }));
      return new Response(null, { status: 204 });
    });
    const { service } = build({ ZOOM_HOSTS: zoomHostEnv, ZOOM_API_BASE_URL: 'https://api.zoom.test/v2', ZOOM_OAUTH_URL: 'https://zoom.test/oauth/token' });
    const meeting = await service.create(teacher, courseId, input(at(20)));
    const webinar = await service.create(teacher, courseId, input(at(20), { format: 'WEBINAR' }));
    expect(meeting.provider).toBe('ZOOM');
    expect(await hostOf(meeting.id)).toBe('host1');
    expect(await hostOf(webinar.id)).toBe('host3');
    const second = await service.create(teacher, courseId, input(at(22)));
    // The 22:00 meeting moves to 20:30: host1 is busy, so it is recreated on host2 (same account).
    await service.update(teacher, second.id, { startsAt: at(20, 30) });
    expect(await hostOf(second.id)).toBe('host2');
    await service.cancel(teacher, webinar.id, undefined);
    expect(calls).toEqual([
      'token acct-shared',
      'POST /users/one%40example.test/meetings Bearer tok-acct-shared',
      'token acct-3',
      'POST /users/three%40example.test/webinars Bearer tok-acct-3',
      'POST /users/one%40example.test/meetings Bearer tok-acct-shared',
      'POST /users/two%40example.test/meetings Bearer tok-acct-shared',
      // Every delete is preceded by the read-only ownership check.
      'GET /meetings/7003 Bearer tok-acct-shared',
      'DELETE /meetings/7003 Bearer tok-acct-shared',
      'GET /webinars/7002 Bearer tok-acct-3',
      'DELETE /webinars/7002 Bearer tok-acct-3',
    ]);
    const row = await prisma.liveClass.findUniqueOrThrow({ where: { id: second.id } });
    expect(row.zoomMeetingId).toBe('7004');
  });
});
