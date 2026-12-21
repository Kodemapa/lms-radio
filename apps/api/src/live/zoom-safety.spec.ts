import { fakeConfig } from '../test-utils';
import { parseZoomHosts, type ZoomHostConfig } from './zoom-hosts';
import { ZoomCalendarUnknownError, ZoomClient, ZoomNotOursError } from './zoom.client';

/**
 * The LMS must never change a Zoom meeting or webinar it did not create, and must not book a
 * host whose Zoom calendar it can't read. Zoom is stubbed (no network): every call is recorded.
 */
const hosts = parseZoomHosts({
  ZOOM_ACCOUNT_ID: 'acct',
  ZOOM_CLIENT_ID: 'c',
  ZOOM_CLIENT_SECRET: 's',
  ZOOM_SDK_KEY: 'k',
  ZOOM_SDK_SECRET: 'ks',
  ZOOM_WEBHOOK_SECRET_TOKEN: 'w',
  ZOOM_HOST_1_USER: 'meetings@example.org',
  ZOOM_HOST_2_USER: 'webinars@example.org',
  ZOOM_HOST_2_LICENSES: 'meeting,webinar',
}).hosts;
const config = fakeConfig({ LIVE_PROVIDER: 'zoom', ZOOM_HOSTS: hosts, ZOOM_API_BASE_URL: 'https://api.zoom.test/v2', ZOOM_OAUTH_URL: 'https://zoom.test/oauth/token' });
const MIN = 60_000;
const BUFFER = 10 * MIN;
const slotStart = new Date('2027-02-01T10:00:00Z');
const slot = { startsAt: slotStart, endsAt: new Date(slotStart.getTime() + 70 * MIN) };
const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
const at = (minutes: number) => iso(new Date(slotStart.getTime() + minutes * MIN));
const noneOurs = async (_entries: { id: string; createdAt: Date | null }[]) => new Set<string>();

type Handler = (method: string, path: string, query: URLSearchParams) => Response | undefined;

/** Stubs fetch; `handler` answers Zoom API calls (undefined → 404). Returns the call log. */
function stubZoom(handler: Handler): string[] {
  const calls: string[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/oauth/token')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }));
    const method = init?.method ?? 'GET';
    const path = decodeURIComponent(url.pathname.replace('/v2', ''));
    calls.push(`${method} ${path}`);
    return handler(method, path, url.searchParams) ?? new Response(JSON.stringify({ code: 3001 }), { status: 404 });
  });
  return calls;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
/** A calendar: meetings and webinars per user. */
const calendar =
  (meetings: Record<string, unknown[]>, webinars: Record<string, unknown[]> = {}, extra: Handler = () => undefined): Handler =>
  (method, path, query) => {
    const list = path.match(/^\/users\/([^/]+)\/(meetings|webinars)$/);
    if (method === 'GET' && list) {
      const [, user, kind] = list;
      return kind === 'meetings' ? json({ meetings: meetings[user!] ?? [], next_page_token: '' }) : json({ webinars: webinars[user!] ?? [], next_page_token: '' });
    }
    return extra(method, path, query);
  };

describe('Ownership check before every change', () => {
  const client = new ZoomClient(config);
  const host = client.readyHosts()[0]!;
  const ours = { id: '777', hostId: 'zu-1', createdAt: new Date('2026-12-17T08:00:00Z') };
  const input = { topic: 'CTG', startsAt: slotStart, durationMin: 60 };
  afterEach(() => jest.restoreAllMocks());

  it('records Zoom\'s host id and creation time when it creates a meeting', async () => {
    stubZoom((method) => (method === 'POST' ? json({ id: 777, password: 'p', host_id: 'zu-1', created_at: '2026-12-17T08:00:00Z' }, 201) : undefined));
    await expect(client.create(host, 'MEETING', input)).resolves.toEqual({ ...ours, password: 'p' });
  });

  it('changes its own meeting only after reading it back and matching both', async () => {
    const calls = stubZoom((method, path) =>
      path === '/meetings/777' && method === 'GET' ? json({ id: 777, host_id: 'zu-1', created_at: '2026-12-17T08:00:00Z' }) : method !== 'GET' ? new Response(null, { status: 204 }) : undefined,
    );
    await client.update(host, 'MEETING', ours, input);
    await client.end(host, 'MEETING', ours);
    await client.remove(host, 'MEETING', ours);
    expect(calls).toEqual(['GET /meetings/777', 'PATCH /meetings/777', 'GET /meetings/777', 'PUT /meetings/777/status', 'GET /meetings/777', 'DELETE /meetings/777']);
  });

  it.each([
    ['another host user', { id: 777, host_id: 'client-user', created_at: '2026-12-17T08:00:00Z' }],
    ['a reused id (other creation time)', { id: 777, host_id: 'zu-1', created_at: '2025-04-01T12:00:00Z' }],
    ['no creation time', { id: 777, host_id: 'zu-1' }],
    ['another id', { id: 778, host_id: 'zu-1', created_at: '2026-12-17T08:00:00Z' }],
  ])('refuses to update, end or delete when Zoom reports %s', async (_label, found) => {
    const calls = stubZoom((method) => (method === 'GET' ? json(found) : new Response(null, { status: 204 })));
    await expect(client.update(host, 'MEETING', ours, input)).rejects.toThrow(ZoomNotOursError);
    await expect(client.end(host, 'WEBINAR', ours)).rejects.toThrow(ZoomNotOursError);
    await expect(client.remove(host, 'MEETING', ours)).rejects.toThrow(ZoomNotOursError);
    expect(calls.every((c) => c.startsWith('GET '))).toBe(true);
  });

  it('refuses without asking Zoom when the LMS has no record of creating it', async () => {
    const calls = stubZoom(() => json({}));
    for (const missing of [{ ...ours, hostId: null }, { ...ours, createdAt: null }, { ...ours, id: '' }]) {
      await expect(client.remove(host, 'MEETING', missing)).rejects.toThrow(ZoomNotOursError);
    }
    expect(calls).toEqual([]);
  });

  it('does nothing to a meeting that no longer exists (and won\'t reschedule it)', async () => {
    const calls = stubZoom(() => undefined);
    await client.remove(host, 'MEETING', ours);
    await client.end(host, 'MEETING', ours);
    await expect(client.update(host, 'MEETING', ours, input)).rejects.toMatchObject({ response: { code: 'ZOOM_MEETING_GONE' } });
    expect(calls).toEqual(['GET /meetings/777', 'GET /meetings/777', 'GET /meetings/777']);
  });

  it('changes nothing if the ownership check itself fails', async () => {
    const calls = stubZoom(() => json({}, 500));
    await expect(client.remove(host, 'MEETING', ours)).rejects.toMatchObject({ response: { code: 'ZOOM_UNAVAILABLE' } });
    expect(calls).toEqual(['GET /meetings/777']);
  });
});

describe('Read-only calendar check', () => {
  const client = new ZoomClient(config);
  const [meetingHost, webinarHost] = client.readyHosts() as [ZoomHostConfig, ZoomHostConfig];
  const check = (host = meetingHost, ours = noneOurs) => client.calendarClash(host, slot, BUFFER, ours, new Date('2027-02-01T09:00:00Z'));
  afterEach(() => jest.restoreAllMocks());

  it('finds an overlapping client meeting, using only GET requests', async () => {
    const calls = stubZoom(calendar({ 'meetings@example.org': [{ id: 1, type: 2, start_time: at(30), duration: 60, created_at: '2026-01-01T00:00:00Z' }] }));
    await expect(check()).resolves.toBe(true);
    expect(calls.every((c) => c.startsWith('GET '))).toBe(true);
    expect(calls).toEqual(['GET /users/meetings@example.org/meetings', 'GET /users/meetings@example.org/webinars']);
  });

  it('is free when the client\'s meetings are clear of the slot and the buffer', async () => {
    stubZoom(calendar({ 'meetings@example.org': [
      { id: 1, type: 2, start_time: at(-120), duration: 60 }, // ends 60 min before
      { id: 2, type: 2, start_time: at(70), duration: 30 }, // starts when our slot (with buffer) ends
    ] }));
    await expect(check()).resolves.toBe(false);
  });

  it('keeps the buffer after a client meeting', async () => {
    stubZoom(calendar({ 'meetings@example.org': [{ id: 1, type: 2, start_time: at(-65), duration: 60 }] }));
    await expect(check()).resolves.toBe(true);
  });

  it('treats a running meeting as busy until now, even past its scheduled end', async () => {
    stubZoom(calendar({ 'meetings@example.org': [{ id: 1, type: 1, status: 'started', start_time: at(-300), duration: 30 }] }));
    const now = new Date(slotStart.getTime() - 5 * MIN);
    await expect(client.calendarClash(meetingHost, slot, BUFFER, noneOurs, now)).resolves.toBe(true);
  });

  it('skips the LMS\'s own meetings, matched by id and creation time', async () => {
    const entry = { id: 5, type: 2, start_time: at(0), duration: 60, created_at: '2026-12-17T08:00:00Z' };
    stubZoom(calendar({ 'meetings@example.org': [entry] }));
    const asked: unknown[] = [];
    const ours = async (entries: { id: string; createdAt: Date | null }[]) => {
      asked.push(...entries);
      return new Set(['5']);
    };
    await expect(check(meetingHost, ours)).resolves.toBe(false);
    expect(asked).toEqual([{ id: '5', createdAt: new Date('2026-12-17T08:00:00Z') }]);
  });

  it('reads the occurrences of a recurring meeting with a fixed time', async () => {
    stubZoom(
      calendar({ 'meetings@example.org': [{ id: 8, type: 8, start_time: at(-7 * 24 * 60), duration: 45 }] }, {}, (method, path) =>
        method === 'GET' && path === '/meetings/8'
          ? json({ id: 8, occurrences: [{ start_time: at(-24 * 60), duration: 45, status: 'available' }, { start_time: at(15), duration: 45, status: 'available' }] })
          : undefined,
      ),
    );
    await expect(check()).resolves.toBe(true);
  });

  it('ignores deleted occurrences', async () => {
    stubZoom(
      calendar({ 'meetings@example.org': [{ id: 8, type: 8, start_time: at(15), duration: 45 }] }, {}, (method, path) =>
        path === '/meetings/8' ? json({ id: 8, occurrences: [{ start_time: at(15), duration: 45, status: 'deleted' }] }) : undefined,
      ),
    );
    await expect(check()).resolves.toBe(false);
  });

  it.each([
    ['a recurring meeting with no fixed time', calendar({ 'meetings@example.org': [{ id: 3, type: 3 }] })],
    ['an entry without a start time', calendar({ 'meetings@example.org': [{ id: 2, type: 2, duration: 60 }] })],
    ['a missing scope (403)', () => json({ code: 4711 }, 403)],
    ['a Zoom outage (500)', () => json({}, 500)],
    ['an unexpected answer', () => json({ something: 'else' })],
  ])('cannot verify the calendar with %s', async (_label, handler) => {
    stubZoom(handler);
    await expect(check()).rejects.toThrow(ZoomCalendarUnknownError);
  });

  it('marks a no-fixed-time recurring meeting or webinar as "floating" (retrying will not help)', async () => {
    stubZoom(calendar({ 'meetings@example.org': [{ id: 3, type: 3 }] }));
    await expect(check()).rejects.toMatchObject({ floating: true });
    stubZoom(calendar({}, { 'meetings@example.org': [{ id: 6, type: 6 }] }));
    await expect(check()).rejects.toMatchObject({ floating: true });
    stubZoom(() => json({}, 500));
    await expect(check()).rejects.toMatchObject({ floating: false });
  });

  it('cannot verify when Zoom is unreachable', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('/oauth/token')) return json({ access_token: 'tok', expires_in: 3600 });
      throw new TypeError('fetch failed');
    });
    await expect(check()).rejects.toThrow(ZoomCalendarUnknownError);
  });

  it('checks webinars too, including on a host configured for meetings only', async () => {
    stubZoom(calendar({}, { 'meetings@example.org': [{ id: 9, type: 5, start_time: at(10), duration: 60 }] }));
    await expect(check()).resolves.toBe(true);
  });

  it('reads "no Webinars licence" as no webinars only on a meetings-only host', async () => {
    const noLicence: Handler = (method, path) =>
      path.endsWith('/webinars') ? json({ code: 200, message: 'Webinar plan is missing' }, 400) : path.endsWith('/meetings') ? json({ meetings: [] }) : undefined;
    stubZoom(noLicence);
    await expect(check(meetingHost)).resolves.toBe(false);
    await expect(check(webinarHost)).rejects.toThrow(ZoomCalendarUnknownError);
  });

  it('follows every page, and gives up when there are too many', async () => {
    let pages = 0;
    stubZoom((method, path, query) => {
      if (path.endsWith('/webinars')) return json({ webinars: [] });
      pages++;
      const token = query.get('next_page_token');
      if (!token) return json({ meetings: [{ id: 1, type: 2, start_time: at(-600), duration: 30 }], next_page_token: 'p2' });
      return json({ meetings: [{ id: 2, type: 2, start_time: at(20), duration: 30 }], next_page_token: '' });
    });
    await expect(check()).resolves.toBe(true);
    expect(pages).toBe(2);

    jest.restoreAllMocks();
    stubZoom((method, path) => (path.endsWith('/meetings') ? json({ meetings: [], next_page_token: 'more' }) : json({ webinars: [] })));
    await expect(check()).rejects.toThrow(ZoomCalendarUnknownError);
  });
});
