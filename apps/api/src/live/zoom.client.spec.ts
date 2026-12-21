import { ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { fakeConfig } from '../test-utils';
import { LiveBus } from './live-bus';
import { MemoryZoomCoordination } from './zoom-coordination';
import { parseZoomHosts } from './zoom-hosts';
import { meetingSdkSignature, verifyZoomWebhook, ZoomClient, zoomUrlValidation } from './zoom.client';

const SECRET = 'webhook-secret-token';
const zoomEnv = {
  ZOOM_ACCOUNT_ID: 'acct',
  ZOOM_CLIENT_ID: 'client',
  ZOOM_CLIENT_SECRET: 'client-secret',
  ZOOM_SDK_KEY: 'sdk-key',
  ZOOM_SDK_SECRET: 'sdk-secret',
  ZOOM_WEBHOOK_SECRET_TOKEN: SECRET,
  ZOOM_HOST_USER: 'host@example.org',
  ZOOM_API_BASE_URL: 'https://api.zoom.test/v2',
  ZOOM_OAUTH_URL: 'https://zoom.test/oauth/token',
  ZOOM_SDK_VERSION: '6.10.5',
} as const;

describe('Meeting SDK signature', () => {
  it('is an HS256 JWT over the meeting number and role, signed with the SDK secret', () => {
    const token = meetingSdkSignature('key', 'secret', '123456789', 1, 1_800_000_000);
    const [header, payload, signature] = token.split('.');
    expect(JSON.parse(Buffer.from(header!, 'base64url').toString())).toEqual({ alg: 'HS256', typ: 'JWT' });
    const claims = JSON.parse(Buffer.from(payload!, 'base64url').toString());
    expect(claims).toMatchObject({ appKey: 'key', sdkKey: 'key', mn: '123456789', role: 1 });
    expect(claims.exp - claims.iat).toBe(2 * 60 * 60);
    expect(claims.iat).toBeLessThan(1_800_000_000);
    expect(signature).toBe(createHmac('sha256', 'secret').update(`${header}.${payload}`).digest('base64url'));
  });
});

describe('Zoom webhook verification', () => {
  const body = '{"event":"meeting.started","payload":{"object":{"id":1}}}';
  const now = 1_800_000_000_000;
  const ts = String(now / 1000);
  const good = `v0=${createHmac('sha256', SECRET).update(`v0:${ts}:${body}`).digest('hex')}`;

  it('accepts a correct signature', () => expect(verifyZoomWebhook(SECRET, body, ts, good, now)).toBe(true));
  it('rejects a changed body', () => expect(verifyZoomWebhook(SECRET, body.replace('1', '2'), ts, good, now)).toBe(false));
  it('rejects a wrong secret', () => expect(verifyZoomWebhook('other', body, ts, good, now)).toBe(false));
  it('rejects old deliveries (replay)', () => expect(verifyZoomWebhook(SECRET, body, ts, good, now + 6 * 60_000)).toBe(false));
  it('rejects missing headers', () => {
    expect(verifyZoomWebhook(SECRET, body, undefined, good, now)).toBe(false);
    expect(verifyZoomWebhook(SECRET, body, ts, undefined, now)).toBe(false);
    expect(verifyZoomWebhook(SECRET, body, 'abc', good, now)).toBe(false);
  });
  it('answers the URL validation challenge', () => {
    expect(zoomUrlValidation(SECRET, 'plain')).toEqual({
      plainToken: 'plain',
      encryptedToken: createHmac('sha256', SECRET).update('plain').digest('hex'),
    });
  });
});

const tokenResponse = (token = 'tok', expiresIn = 3600) => new Response(JSON.stringify({ access_token: token, expires_in: expiresIn }));

/** Two separate Zoom accounts: host1 (meetings + webinars) and host2 (meetings). */
const twoAccounts = parseZoomHosts({
  ZOOM_HOST_1_USER: 'one@example.org',
  ZOOM_HOST_1_LICENSES: 'meeting,webinar',
  ZOOM_HOST_1_ACCOUNT_ID: 'acct-1',
  ZOOM_HOST_1_CLIENT_ID: 'client-1',
  ZOOM_HOST_1_CLIENT_SECRET: 'secret-1',
  ZOOM_HOST_1_SDK_KEY: 'sdk-1',
  ZOOM_HOST_1_SDK_SECRET: 'sdk-secret-1',
  ZOOM_HOST_1_WEBHOOK_SECRET_TOKEN: 'hook-1',
  ZOOM_HOST_2_USER: 'two@example.org',
  ZOOM_HOST_2_ACCOUNT_ID: 'acct-2',
  ZOOM_HOST_2_CLIENT_ID: 'client-2',
  ZOOM_HOST_2_CLIENT_SECRET: 'secret-2',
  ZOOM_HOST_2_SDK_KEY: 'sdk-2',
  ZOOM_HOST_2_SDK_SECRET: 'sdk-secret-2',
  ZOOM_HOST_2_WEBHOOK_SECRET_TOKEN: 'hook-2',
}).hosts;
const multiEnv = { LIVE_PROVIDER: 'auto' as const, ZOOM_HOSTS: twoAccounts, ZOOM_API_BASE_URL: 'https://api.zoom.test/v2', ZOOM_OAUTH_URL: 'https://zoom.test/oauth/token' };

describe('ZoomClient', () => {
  afterEach(() => jest.restoreAllMocks());

  it('uses the mock meeting in development without credentials', () => {
    expect(new ZoomClient(fakeConfig({ LIVE_PROVIDER: 'auto' })).provider()).toBe('MOCK');
  });

  it('refuses to fall back to the mock in production', () => {
    const client = new ZoomClient(fakeConfig({ NODE_ENV: 'production', LIVE_PROVIDER: 'auto' }));
    expect(() => client.provider()).toThrow(ServiceUnavailableException);
  });

  it('uses Zoom once every credential is set', () => {
    expect(new ZoomClient(fakeConfig({ LIVE_PROVIDER: 'auto', ...zoomEnv })).provider()).toBe('ZOOM');
    expect(new ZoomClient(fakeConfig(multiEnv)).provider()).toBe('ZOOM');
  });

  it('books the configured hosts in the mock, or stand-ins when none is configured', () => {
    const configured = parseZoomHosts({ ZOOM_HOST_1_USER: 'a@example.org', ZOOM_HOST_2_USER: 'b@example.org' }).hosts;
    expect(new ZoomClient(fakeConfig({ ZOOM_HOSTS: configured })).bookableHosts('MOCK').map((h) => h.key)).toEqual(['host1', 'host2']);
    expect(new ZoomClient(fakeConfig({ ZOOM_MOCK_HOSTS: 3 })).bookableHosts('MOCK').map((h) => h.key)).toEqual(['mock1', 'mock2', 'mock3']);
    // The older single host without credentials doesn't limit the mock to one meeting host.
    expect(new ZoomClient(fakeConfig({ ZOOM_HOST_USER: 'live@example.org' })).bookableHosts('MOCK').map((h) => h.key)).toEqual(['mock1', 'mock2', 'mock3']);
    // Real Zoom only books hosts with complete credentials.
    expect(new ZoomClient(fakeConfig({ ZOOM_HOSTS: configured })).bookableHosts('ZOOM')).toEqual([]);
  });

  it('creates a meeting with a cached server-to-server token (single host)', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      calls.push({ url, init: init ?? {} });
      if (url.startsWith('https://zoom.test/oauth/token')) return tokenResponse();
      return new Response(JSON.stringify({ id: 987654321, password: 'pw' }), { status: 201 });
    });
    const client = new ZoomClient(fakeConfig({ LIVE_PROVIDER: 'zoom', ...zoomEnv }));
    const [host] = client.readyHosts();
    expect(host).toMatchObject({ key: 'default', user: 'host@example.org', formats: ['MEETING'] });
    const input = { topic: 'CTG review', startsAt: new Date('2026-12-01T04:30:00Z'), durationMin: 60 };
    await expect(client.create(host!, 'MEETING', input)).resolves.toEqual({ id: '987654321', password: 'pw', hostId: null, createdAt: null });
    await client.create(host!, 'MEETING', input);
    // One token request for two API calls.
    expect(calls.filter((c) => c.url.includes('/oauth/token'))).toHaveLength(1);
    const token = calls.find((c) => c.url.includes('/oauth/token'))!;
    expect(token.url).toContain('grant_type=account_credentials');
    expect(token.url).toContain('account_id=acct');
    expect((token.init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from('client:client-secret').toString('base64')}`);
    const create = calls.find((c) => c.url.endsWith('/users/host%40example.org/meetings'))!;
    const sent = JSON.parse(String(create.init.body));
    expect(sent).toMatchObject({ topic: 'CTG review', type: 2, duration: 60, start_time: '2026-12-01T04:30:00Z' });
    expect(sent.settings).toMatchObject({ join_before_host: false, auto_recording: 'none' });
  });

  it('keeps one token per account and uses each account\'s own credentials', async () => {
    const auth: string[] = [];
    const bearer: string[] = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (url.includes('/oauth/token')) {
        auth.push(new URL(url).searchParams.get('account_id')!);
        return tokenResponse(`tok-${new URL(url).searchParams.get('account_id')}`);
      }
      bearer.push(`${url.split('/users/')[1]?.split('/')[0]} ${headers.authorization}`);
      return new Response(JSON.stringify({ id: 1, password: 'p' }), { status: 201 });
    });
    const client = new ZoomClient(fakeConfig(multiEnv));
    const [one, two] = client.readyHosts();
    const input = { topic: 'x', startsAt: new Date(), durationMin: 30 };
    await client.create(one!, 'MEETING', input);
    await client.create(two!, 'MEETING', input);
    await client.create(one!, 'MEETING', input);
    expect(auth).toEqual(['acct-1', 'acct-2']);
    expect(bearer).toEqual(['one%40example.org Bearer tok-acct-1', 'two%40example.org Bearer tok-acct-2', 'one%40example.org Bearer tok-acct-1']);
  });

  it('shares tokens between API processes through the coordination store, and renews them before expiry', async () => {
    let issued = 0;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      String(input).includes('/oauth/token') ? tokenResponse(`tok${++issued}`, issued === 1 ? 3600 : 3600) : new Response('{}', { status: 200 }),
    );
    let now = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const shared = new MemoryZoomCoordination(() => now);
    const a = new ZoomClient(fakeConfig(multiEnv), shared);
    const b = new ZoomClient(fakeConfig(multiEnv), shared);
    const host = a.readyHosts()[0]!;
    await expect(a.accessToken(host)).resolves.toBe('tok1');
    await expect(b.accessToken(host)).resolves.toBe('tok1');
    // 56 minutes later fewer than 5 minutes are left: renewed once, then shared again.
    now += 56 * 60_000;
    await expect(b.accessToken(host)).resolves.toBe('tok2');
    await expect(a.accessToken(host)).resolves.toBe('tok2');
    expect(issued).toBe(2);
  });

  it('fetches one token when many requests need it at once', async () => {
    let issued = 0;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('/oauth/token')) {
        issued++;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return tokenResponse();
      }
      return new Response('{}', { status: 200 });
    });
    const client = new ZoomClient(fakeConfig(multiEnv));
    const host = client.readyHosts()[0]!;
    await Promise.all(Array.from({ length: 5 }, () => client.accessToken(host)));
    expect(issued).toBe(1);
  });

  it('gets a new token once when Zoom answers 401', async () => {
    let issued = 0;
    let calls = 0;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).includes('/oauth/token')) return tokenResponse(`tok${++issued}`);
      calls++;
      const auth = ((init?.headers ?? {}) as Record<string, string>).authorization;
      return auth === 'Bearer tok1' ? new Response('', { status: 401 }) : new Response(JSON.stringify({ token: 'zak' }), { status: 200 });
    });
    const client = new ZoomClient(fakeConfig(multiEnv));
    await expect(client.hostZak(client.readyHosts()[0]!)).resolves.toBe('zak');
    expect(issued).toBe(2);
    expect(calls).toBe(2);
  });

  it('schedules, updates, ends and deletes webinars on the webinar endpoints', async () => {
    const calls: { method: string; url: string; body: unknown }[] = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/oauth/token')) return tokenResponse();
      calls.push({ method: init?.method ?? 'GET', url: url.replace('https://api.zoom.test/v2', ''), body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const created = { id: 55501, password: 'w', host_id: 'zu-one', created_at: '2026-12-17T08:00:00Z' };
      if (init?.method === 'POST') return new Response(JSON.stringify(created), { status: 201 });
      if (!init?.method || init.method === 'GET') return new Response(JSON.stringify(created));
      return new Response(null, { status: 204 });
    });
    const client = new ZoomClient(fakeConfig(multiEnv));
    const host = client.readyHosts()[0]!;
    const input = { topic: 'Grand rounds', startsAt: new Date('2026-12-20T10:00:00Z'), durationMin: 90 };
    const webinar = await client.create(host, 'WEBINAR', input);
    expect(webinar).toEqual({ id: '55501', password: 'w', hostId: 'zu-one', createdAt: new Date('2026-12-17T08:00:00Z') });
    await client.update(host, 'WEBINAR', webinar, input);
    await client.end(host, 'WEBINAR', webinar);
    await client.remove(host, 'WEBINAR', webinar);
    // Each change is preceded by the read-only ownership check.
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'POST /users/one%40example.org/webinars',
      'GET /webinars/55501',
      'PATCH /webinars/55501',
      'GET /webinars/55501',
      'PUT /webinars/55501/status',
      'GET /webinars/55501',
      'DELETE /webinars/55501?cancel_webinar_reminder=false',
    ]);
    expect(calls[0]!.body).toMatchObject({ type: 5, duration: 90, settings: { approval_type: 2, auto_recording: 'none' } });
  });

  it('signs joins with the SDK app of the class\'s own account', () => {
    const client = new ZoomClient(fakeConfig(multiEnv));
    const [one, two] = client.readyHosts();
    expect(client.sdkKey(two!)).toBe('sdk-2');
    const claims = JSON.parse(Buffer.from(client.signature(two!, '123', false).split('.')[1]!, 'base64url').toString());
    expect(claims).toMatchObject({ sdkKey: 'sdk-2', mn: '123', role: 0 });
    expect(client.signature(one!, '123', true).split('.')[2]).not.toBe(client.signature(two!, '123', true).split('.')[2]);
  });

  it('accepts webhooks signed by any configured account and answers with that account\'s secret', () => {
    const client = new ZoomClient(fakeConfig(multiEnv));
    const body = '{"event":"webinar.started"}';
    const ts = String(Math.floor(Date.now() / 1000));
    const sign = (secret: string) => `v0=${createHmac('sha256', secret).update(`v0:${ts}:${body}`).digest('hex')}`;
    expect(client.webhookSecret(body, ts, sign('hook-2'))).toBe('hook-2');
    expect(client.webhookSecret(body, ts, sign('hook-1'))).toBe('hook-1');
    expect(client.webhookSecret(body, ts, sign('other'))).toBeNull();
    expect(client.urlValidation('plain', 'hook-2')).toEqual(zoomUrlValidation('hook-2', 'plain'));
  });

  it('reports a host\'s licence as Zoom sees it', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/oauth/token')) return tokenResponse();
      if (url.endsWith('/settings')) return new Response(JSON.stringify({ feature: { webinar: true, webinar_capacity: 500, meeting_capacity: 100 } }));
      return new Response(JSON.stringify({ type: 2 }));
    });
    const client = new ZoomClient(fakeConfig(multiEnv));
    await expect(client.checkHost(client.readyHosts()[0]!)).resolves.toEqual({ licensed: true, webinar: true, webinarCapacity: 500, meetingCapacity: 100 });
  });

  it.each([
    ['credentials', (url: string) => (url.includes('/oauth/token') ? new Response('{}', { status: 400 }) : new Response('{}'))],
    ['network', (url: string) => (url.includes('/oauth/token') ? tokenResponse() : Promise.reject(new Error('offline')))],
    ['user', (url: string) => (url.includes('/oauth/token') ? tokenResponse() : new Response('{}', { status: 404 }))],
    ['userScope', (url: string) => (url.includes('/oauth/token') ? tokenResponse() : new Response('{}', { status: 403 }))],
    [
      'settingsScope',
      (url: string) =>
        url.includes('/oauth/token') ? tokenResponse() : url.endsWith('/settings') ? new Response('{}', { status: 403 }) : new Response(JSON.stringify({ type: 2 })),
    ],
  ] as const)('the host check names what failed: %s', async (reason, answer) => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => answer(String(input)));
    const client = new ZoomClient(fakeConfig(multiEnv));
    await expect(client.checkHost(client.readyHosts()[0]!)).rejects.toMatchObject({ reason });
    // Only read calls were made.
    const calls = (globalThis.fetch as jest.Mock).mock.calls.map(([url, init]) => `${(init as RequestInit | undefined)?.method ?? 'GET'} ${String(url)}`);
    expect(calls.every((c) => c.startsWith('GET ') || c.includes('/oauth/token'))).toBe(true);
  });

  it('reports Zoom failures as 503 without leaking the response', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      String(input).includes('/oauth/token') ? tokenResponse() : new Response('secret details', { status: 500 }),
    );
    const client = new ZoomClient(fakeConfig({ LIVE_PROVIDER: 'zoom', ...zoomEnv }));
    const owned = { id: '1', hostId: 'zu', createdAt: new Date('2026-12-17T08:00:00Z') };
    await expect(client.update(client.readyHosts()[0]!, 'MEETING', owned, { topic: 'x', startsAt: new Date(), durationMin: 30 })).rejects.toThrow(ServiceUnavailableException);
  });

  it('treats deleting a missing meeting as done', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      String(input).includes('/oauth/token') ? tokenResponse() : new Response('', { status: 404 }),
    );
    const client = new ZoomClient(fakeConfig({ LIVE_PROVIDER: 'zoom', ...zoomEnv }));
    const owned = { id: '1', hostId: 'zu', createdAt: new Date('2026-12-17T08:00:00Z') };
    await expect(client.remove(client.readyHosts()[0]!, 'MEETING', owned)).resolves.toBeUndefined();
  });
});

describe('LiveBus', () => {
  it('wakes waiting polls on a change', async () => {
    const bus = new LiveBus();
    const started = Date.now();
    const waiting = bus.wait('c1', 5000);
    expect(bus.waiting('c1')).toBe(1);
    bus.notify('c1');
    await waiting;
    expect(Date.now() - started).toBeLessThan(1000);
    expect(bus.waiting('c1')).toBe(0);
  });

  it('times out and cleans up', async () => {
    const bus = new LiveBus();
    await bus.wait('c1', 10);
    expect(bus.waiting('c1')).toBe(0);
    bus.notify('c2'); // nobody waiting: no error
  });
});
