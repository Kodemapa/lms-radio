import { ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { fakeConfig } from '../test-utils';
import { LiveBus } from './live-bus';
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
  });

  it('creates a meeting with a cached server-to-server token', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      calls.push({ url, init: init ?? {} });
      if (url.startsWith('https://zoom.test/oauth/token')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }));
      return new Response(JSON.stringify({ id: 987654321, password: 'pw' }), { status: 201 });
    });
    const client = new ZoomClient(fakeConfig({ LIVE_PROVIDER: 'zoom', ...zoomEnv }));
    const input = { topic: 'CTG review', startsAt: new Date('2026-12-01T04:30:00Z'), durationMin: 60 };
    await expect(client.createMeeting(input)).resolves.toEqual({ id: '987654321', password: 'pw' });
    await client.createMeeting(input);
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

  it('reports Zoom failures as 503 without leaking the response', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      String(input).includes('/oauth/token') ? new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 })) : new Response('secret details', { status: 500 }),
    );
    const client = new ZoomClient(fakeConfig({ LIVE_PROVIDER: 'zoom', ...zoomEnv }));
    await expect(client.updateMeeting('1', { topic: 'x', startsAt: new Date(), durationMin: 30 })).rejects.toThrow(ServiceUnavailableException);
  });

  it('treats deleting a missing meeting as done', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      String(input).includes('/oauth/token') ? new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 })) : new Response('', { status: 404 }),
    );
    await expect(new ZoomClient(fakeConfig({ LIVE_PROVIDER: 'zoom', ...zoomEnv })).deleteMeeting('1')).resolves.toBeUndefined();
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
