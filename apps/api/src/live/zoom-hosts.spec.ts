import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateEnv } from '../config/env.schema';
import { MemoryZoomCoordination, RedisZoomCoordination } from './zoom-coordination';
import { mockHosts, parseZoomHosts, suitableHosts } from './zoom-hosts';

const shared = {
  ZOOM_ACCOUNT_ID: 'acct-shared',
  ZOOM_CLIENT_ID: 'client',
  ZOOM_CLIENT_SECRET: 'secret',
  ZOOM_SDK_KEY: 'sdk',
  ZOOM_SDK_SECRET: 'sdk-secret',
  ZOOM_WEBHOOK_SECRET_TOKEN: 'hook',
};

describe('Zoom host configuration', () => {
  it('reads three hosts of one shared account', () => {
    const { hosts, issues } = parseZoomHosts({
      ...shared,
      ZOOM_HOST_1_USER: 'one@example.org',
      ZOOM_HOST_1_LABEL: 'Fellowship classes',
      ZOOM_HOST_2_USER: 'two@example.org',
      ZOOM_HOST_2_LICENSES: 'meeting, webinar',
      ZOOM_HOST_2_WEBINAR_CAPACITY: '500',
      ZOOM_HOST_3_USER: 'three@example.org',
      ZOOM_HOST_3_MEETING_CAPACITY: '300',
    });
    expect(issues).toEqual([]);
    expect(hosts.map((h) => [h.key, h.label, h.formats, h.account?.accountId])).toEqual([
      ['host1', 'Fellowship classes', ['MEETING'], 'acct-shared'],
      ['host2', 'Zoom host 2', ['MEETING', 'WEBINAR'], 'acct-shared'],
      ['host3', 'Zoom host 3', ['MEETING'], 'acct-shared'],
    ]);
    expect(hosts[1]!.webinarCapacity).toBe(500);
    expect(hosts[2]!.meetingCapacity).toBe(300);
  });

  it('gives each host its own account when it has its own apps, falling back per group', () => {
    const { hosts, issues } = parseZoomHosts({
      ...shared,
      ZOOM_HOST_1_USER: 'one@example.org',
      ZOOM_HOST_2_USER: 'two@example.org',
      ZOOM_HOST_2_ACCOUNT_ID: 'acct-2',
      ZOOM_HOST_2_CLIENT_ID: 'client-2',
      ZOOM_HOST_2_CLIENT_SECRET: 'secret-2',
      ZOOM_HOST_2_SDK_KEY: 'sdk-2',
      ZOOM_HOST_2_SDK_SECRET: 'sdk-secret-2',
      ZOOM_HOST_2_WEBHOOK_SECRET_TOKEN: 'hook-2',
      // Own Server-to-Server app, but the shared Meeting SDK app and webhook secret.
      ZOOM_HOST_3_USER: 'three@example.org',
      ZOOM_HOST_3_ACCOUNT_ID: 'acct-3',
      ZOOM_HOST_3_CLIENT_ID: 'client-3',
      ZOOM_HOST_3_CLIENT_SECRET: 'secret-3',
    });
    expect(issues).toEqual([]);
    expect(hosts[0]!.account).toEqual({ accountId: 'acct-shared', clientId: 'client', clientSecret: 'secret', sdkKey: 'sdk', sdkSecret: 'sdk-secret', webhookSecretToken: 'hook' });
    expect(hosts[1]!.account).toMatchObject({ accountId: 'acct-2', sdkKey: 'sdk-2', webhookSecretToken: 'hook-2' });
    expect(hosts[2]!.account).toMatchObject({ accountId: 'acct-3', clientId: 'client-3', sdkKey: 'sdk', webhookSecretToken: 'hook' });
  });

  it('keeps hosts without credentials (mock only) and reports half-set groups', () => {
    const { hosts, issues } = parseZoomHosts({
      ZOOM_HOST_1_USER: 'one@example.org',
      ZOOM_HOST_1_ACCOUNT_ID: 'acct-1',
      ZOOM_HOST_2_CLIENT_ID: 'orphan',
      ZOOM_HOST_3_USER: 'three@example.org',
      ZOOM_HOST_3_LICENSES: 'meeting,seminar',
      ZOOM_HOST_3_WEBINAR_CAPACITY: 'lots',
    });
    expect(hosts.map((h) => [h.key, h.account])).toEqual([
      ['host1', null],
      ['host3', null],
    ]);
    expect(issues.map((i) => i.path)).toEqual(
      expect.arrayContaining(['ZOOM_HOST_1_CLIENT_ID', 'ZOOM_HOST_1_CLIENT_SECRET', 'ZOOM_HOST_2_USER', 'ZOOM_HOST_3_LICENSES', 'ZOOM_HOST_3_WEBINAR_CAPACITY']),
    );
  });

  it('refuses the same Zoom user twice on one account', () => {
    const { issues } = parseZoomHosts({ ...shared, ZOOM_HOST_1_USER: 'one@example.org', ZOOM_HOST_2_USER: 'ONE@example.org' });
    expect(issues).toEqual([{ path: 'ZOOM_HOST_2_USER', message: 'same Zoom user as ZOOM_HOST_1_USER' }]);
  });

  it('still supports the single ZOOM_HOST_USER setup', () => {
    const { hosts } = parseZoomHosts({ ...shared, ZOOM_HOST_USER: 'live@example.org' });
    expect(hosts).toEqual([expect.objectContaining({ key: 'default', user: 'live@example.org', formats: ['MEETING'], account: expect.objectContaining({ accountId: 'acct-shared' }) })]);
    // Numbered hosts replace it.
    expect(parseZoomHosts({ ...shared, ZOOM_HOST_USER: 'live@example.org', ZOOM_HOST_1_USER: 'one@example.org' }).hosts.map((h) => h.key)).toEqual(['host1']);
  });

  describe('validateEnv', () => {
    const base = { DATABASE_URL: 'postgresql://x', JWT_ACCESS_SECRET: 'a'.repeat(32), OTP_SECRET: 'b'.repeat(32), MEDIA_SIGNING_SECRET: 'c'.repeat(32) };

    it('parses the hosts into ZOOM_HOSTS', () => {
      const env = validateEnv({ ...base, ...shared, ZOOM_HOST_1_USER: 'one@example.org', ZOOM_HOST_2_USER: 'two@example.org' });
      expect(env.ZOOM_HOSTS?.map((h) => h.key)).toEqual(['host1', 'host2']);
      expect(env.ZOOM_BOOKING_BUFFER_MIN).toBe(10);
    });

    it('reports host mistakes at startup', () => {
      expect(() => validateEnv({ ...base, ZOOM_HOST_1_ACCOUNT_ID: 'acct' })).toThrow(/ZOOM_HOST_1_USER: required when ZOOM_HOST_1_ACCOUNT_ID is set/);
      expect(() => validateEnv({ ...base, ZOOM_HOST_1_USER: 'one@example.org', ZOOM_HOST_1_LICENSES: 'seminar' })).toThrow(/unknown licence "seminar"/);
    });

    it('accepts .env.example as it is (hosts not filled in yet)', () => {
      const example = Object.fromEntries(
        readFileSync(join(__dirname, '../../.env.example'), 'utf8')
          .split(/\r?\n/)
          .filter((line) => line && !line.startsWith('#') && line.includes('='))
          .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)])
          // Only the live-class section (the rest needs real secrets), empty values included.
          .filter(([key]) => key!.startsWith('ZOOM_') || key === 'LIVE_PROVIDER'),
      );
      const env = validateEnv({ ...example, ...base });
      expect(env.ZOOM_HOSTS).toEqual([]);
      expect(env.LIVE_PROVIDER).toBe('auto');
      // Filled in the documented way, the three hosts are read.
      const filled = validateEnv({ ...example, ...base, ...shared, ZOOM_HOST_1_USER: 'a@example.org', ZOOM_HOST_2_USER: 'b@example.org', ZOOM_HOST_3_USER: 'c@example.org' });
      expect(filled.ZOOM_HOSTS?.map((h) => [h.label, h.formats])).toEqual([
        ['Live classes 1', ['MEETING']],
        ['Live classes 2', ['MEETING']],
        ['Webinars', ['MEETING', 'WEBINAR']],
      ]);
    });

    it('requires a host with complete credentials when LIVE_PROVIDER=zoom', () => {
      expect(() => validateEnv({ ...base, LIVE_PROVIDER: 'zoom' })).toThrow(/at least one Zoom host/);
      expect(() => validateEnv({ ...base, LIVE_PROVIDER: 'zoom', ZOOM_HOST_1_USER: 'one@example.org' })).toThrow(/no Zoom host has complete app credentials/);
      expect(validateEnv({ ...base, ...shared, LIVE_PROVIDER: 'zoom', ZOOM_HOST_1_USER: 'one@example.org' }).ZOOM_HOSTS).toHaveLength(1);
    });
  });
});

describe('suitableHosts', () => {
  const { hosts } = parseZoomHosts({
    ...shared,
    ZOOM_HOST_1_USER: 'big-webinar@example.org',
    ZOOM_HOST_1_LICENSES: 'meeting,webinar',
    ZOOM_HOST_1_WEBINAR_CAPACITY: '1000',
    ZOOM_HOST_2_USER: 'meetings@example.org',
    ZOOM_HOST_2_MEETING_CAPACITY: '100',
    ZOOM_HOST_3_USER: 'small-webinar@example.org',
    ZOOM_HOST_3_LICENSES: 'webinar,meeting',
    ZOOM_HOST_3_WEBINAR_CAPACITY: '500',
  });

  it('gives meetings to meeting-only hosts first, keeping webinar licences free', () => {
    expect(suitableHosts(hosts, 'MEETING', null).map((h) => h.key)).toEqual(['host2', 'host1', 'host3']);
  });

  it('gives webinars only to webinar hosts, smallest that fits first', () => {
    expect(suitableHosts(hosts, 'WEBINAR', null).map((h) => h.key)).toEqual(['host3', 'host1']);
    expect(suitableHosts(hosts, 'WEBINAR', 800).map((h) => h.key)).toEqual(['host1']);
  });

  it('skips hosts too small for the expected attendance (unknown capacity fits)', () => {
    expect(suitableHosts(hosts, 'MEETING', 150).map((h) => h.key)).toEqual(['host1', 'host3']);
    expect(suitableHosts(hosts, 'WEBINAR', 2000)).toEqual([]);
  });

  it('has development stand-ins licensed for both formats', () => {
    expect(mockHosts(2).map((h) => [h.key, h.formats])).toEqual([
      ['mock1', ['MEETING', 'WEBINAR']],
      ['mock2', ['MEETING', 'WEBINAR']],
    ]);
  });
});

describe('Zoom coordination store', () => {
  it('holds a lock for one owner at a time and lets it expire', async () => {
    let now = 1_000;
    const store = new MemoryZoomCoordination(() => now);
    const release = await store.lock('k', 1_000, 0);
    expect(release).not.toBeNull();
    expect(await store.lock('k', 1_000, 0)).toBeNull();
    now += 1_001;
    const second = await store.lock('k', 1_000, 0);
    expect(second).not.toBeNull();
    // The first owner's late release must not free the second owner's lock.
    await release!();
    expect(await store.lock('k', 1_000, 0)).toBeNull();
    await second!();
    expect(await store.lock('k', 1_000, 0)).not.toBeNull();
  });

  it('waits for a lock that is released', async () => {
    const store = new MemoryZoomCoordination();
    const release = await store.lock('k', 5_000, 0);
    setTimeout(() => void release!(), 50);
    expect(await store.lock('k', 5_000, 2_000)).not.toBeNull();
  });

  it('expires values', async () => {
    let now = 0;
    const store = new MemoryZoomCoordination(() => now);
    await store.set('t', 'v', 100);
    expect(await store.get('t')).toBe('v');
    now = 101;
    expect(await store.get('t')).toBeNull();
  });

  it('uses Redis when connected, and process memory while it is not', async () => {
    const data = new Map<string, string>();
    const redis = {
      status: 'ready',
      get: jest.fn(async (k: string) => data.get(k) ?? null),
      set: jest.fn(async (k: string, v: string, ...args: unknown[]) => {
        if (args.includes('NX') && data.has(k)) return null;
        data.set(k, v);
        return 'OK';
      }),
      del: jest.fn(async (k: string) => data.delete(k)),
      eval: jest.fn(async (_script: string, _n: number, k: string, token: string) => (data.get(k) === token ? Number(data.delete(k)) : 0)),
      quit: jest.fn(async () => 'OK'),
    };
    const store = new RedisZoomCoordination(redis as never);
    expect(store.kind).toBe('redis');
    await store.set('a', '1', 1000);
    expect(await store.get('a')).toBe('1');
    const release = await store.lock('lock', 1000, 0);
    expect(await store.lock('lock', 1000, 0)).toBeNull();
    await release!();
    expect(data.has('lock')).toBe(false);

    redis.status = 'reconnecting';
    expect(store.kind).toBe('memory');
    await store.set('b', '2', 1000);
    expect(await store.get('b')).toBe('2');
    expect(data.has('b')).toBe(false);

    // A failing Redis command falls back too.
    redis.status = 'ready';
    redis.get.mockRejectedValueOnce(new Error('timeout'));
    expect(await store.get('b')).toBe('2');
  });
});
