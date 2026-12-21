import { type LiveFormat } from '@obgyn/types';

/**
 * Zoom hosts: the licensed Zoom users classes are created under. Each host belongs to a Zoom
 * account (its Server-to-Server OAuth app, Meeting SDK app and webhook secret). Several hosts
 * may share one account (users of one Zoom account) or each have their own (separate
 * accounts, e.g. one per sign-up email). Configured in apps/api/.env; see docs/ZOOM-SETUP.md.
 *
 *   ZOOM_HOST_1_USER=classes1@example.org     licensed Zoom user (email or user id)
 *   ZOOM_HOST_1_LABEL=Live classes 1           shown to staff
 *   ZOOM_HOST_1_LICENSES=meeting,webinar      what this user may host
 *   ZOOM_HOST_1_MEETING_CAPACITY=100          participants (optional)
 *   ZOOM_HOST_1_WEBINAR_CAPACITY=500          attendees (optional)
 *   ZOOM_HOST_1_ACCOUNT_ID / _CLIENT_ID / _CLIENT_SECRET            own Server-to-Server app
 *   ZOOM_HOST_1_SDK_KEY / _SDK_SECRET                                own Meeting SDK app
 *   ZOOM_HOST_1_WEBHOOK_SECRET_TOKEN                                 own webhook secret
 *
 * A host without its own app credentials uses the shared ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID, …
 * values. Without any ZOOM_HOST_<n>_USER, the older single ZOOM_HOST_USER is the only host.
 */

/** Hosts are read from ZOOM_HOST_1_* to ZOOM_HOST_<this>_*. */
export const ZOOM_MAX_HOSTS = 10;

/** The credentials of one Zoom account's apps. */
export interface ZoomAccountConfig {
  accountId: string;
  clientId: string;
  clientSecret: string;
  sdkKey: string;
  sdkSecret: string;
  webhookSecretToken: string;
}

export interface ZoomHostConfig {
  /** Stable key stored with every booking: "host1" … "host10", or "default" (ZOOM_HOST_USER). */
  key: string;
  label: string;
  /** Zoom user (email or user id) meetings and webinars are created under. */
  user: string;
  /** What the user is licensed to host. */
  formats: LiveFormat[];
  meetingCapacity: number | null;
  webinarCapacity: number | null;
  /** null: credentials incomplete (usable only by the development mock). */
  account: ZoomAccountConfig | null;
}

export interface ZoomHostIssue {
  path: string;
  message: string;
}

type Raw = Record<string, unknown>;

function text(raw: Raw, key: string): string | undefined {
  const value = raw[key];
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

const S2S = ['ACCOUNT_ID', 'CLIENT_ID', 'CLIENT_SECRET'] as const;
const SDK = ['SDK_KEY', 'SDK_SECRET'] as const;

/**
 * One account from `prefix` + ACCOUNT_ID, CLIENT_ID, … (each group all-or-nothing), falling
 * back group by group to `shared`. null if anything is still missing.
 */
function account(raw: Raw, prefix: string, shared: Partial<ZoomAccountConfig>, issues: ZoomHostIssue[]): ZoomAccountConfig | null {
  const group = <K extends string>(names: readonly K[]): Record<K, string | undefined> | null => {
    const values = Object.fromEntries(names.map((n) => [n, text(raw, `${prefix}${n}`)])) as Record<K, string | undefined>;
    const set = names.filter((n) => values[n]);
    if (set.length === 0) return null;
    if (set.length < names.length) {
      for (const n of names) if (!values[n]) issues.push({ path: `${prefix}${n}`, message: `set ${names.map((x) => prefix + x).join(', ')} together` });
    }
    return values;
  };
  const s2s = group(S2S);
  const sdk = group(SDK);
  const merged: Partial<ZoomAccountConfig> = {
    accountId: s2s ? s2s.ACCOUNT_ID : shared.accountId,
    clientId: s2s ? s2s.CLIENT_ID : shared.clientId,
    clientSecret: s2s ? s2s.CLIENT_SECRET : shared.clientSecret,
    sdkKey: sdk ? sdk.SDK_KEY : shared.sdkKey,
    sdkSecret: sdk ? sdk.SDK_SECRET : shared.sdkSecret,
    webhookSecretToken: text(raw, `${prefix}WEBHOOK_SECRET_TOKEN`) ?? shared.webhookSecretToken,
  };
  return complete(merged);
}

const ACCOUNT_FIELDS = ['accountId', 'clientId', 'clientSecret', 'sdkKey', 'sdkSecret', 'webhookSecretToken'] as const;

function complete(value: Partial<ZoomAccountConfig>): ZoomAccountConfig | null {
  return ACCOUNT_FIELDS.every((f) => value[f]) ? (value as ZoomAccountConfig) : null;
}

function capacity(raw: Raw, key: string, issues: ZoomHostIssue[]): number | null {
  const value = text(raw, key);
  if (value === undefined) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 1_000_000) {
    issues.push({ path: key, message: 'must be a whole number of participants' });
    return null;
  }
  return n;
}

function formats(raw: Raw, key: string, issues: ZoomHostIssue[]): LiveFormat[] {
  const value = text(raw, key) ?? 'meeting';
  const parts = value
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  const out: LiveFormat[] = [];
  for (const part of parts) {
    if (part === 'meeting' || part === 'meetings') out.push('MEETING');
    else if (part === 'webinar' || part === 'webinars') out.push('WEBINAR');
    else issues.push({ path: key, message: `unknown licence "${part}" (use meeting, webinar)` });
  }
  return [...new Set(out)];
}

/** Every configured host, from the raw environment (strings as in process.env). */
export function parseZoomHosts(raw: Raw): { hosts: ZoomHostConfig[]; issues: ZoomHostIssue[] } {
  const issues: ZoomHostIssue[] = [];
  const shared: Partial<ZoomAccountConfig> = {
    accountId: text(raw, 'ZOOM_ACCOUNT_ID'),
    clientId: text(raw, 'ZOOM_CLIENT_ID'),
    clientSecret: text(raw, 'ZOOM_CLIENT_SECRET'),
    sdkKey: text(raw, 'ZOOM_SDK_KEY'),
    sdkSecret: text(raw, 'ZOOM_SDK_SECRET'),
    webhookSecretToken: text(raw, 'ZOOM_WEBHOOK_SECRET_TOKEN'),
  };
  const hosts: ZoomHostConfig[] = [];
  const users = new Map<string, string>();
  for (let n = 1; n <= ZOOM_MAX_HOSTS; n++) {
    const prefix = `ZOOM_HOST_${n}_`;
    const user = text(raw, `${prefix}USER`);
    if (!user) {
      // Labels and licences may stay filled in (as in .env.example); credentials may not.
      const stray = [...S2S, ...SDK, 'WEBHOOK_SECRET_TOKEN'].map((k) => `${prefix}${k}`).find((k) => text(raw, k));
      if (stray) issues.push({ path: `${prefix}USER`, message: `required when ${stray} is set` });
      continue;
    }
    const hostFormats = formats(raw, `${prefix}LICENSES`, issues);
    if (hostFormats.length === 0) issues.push({ path: `${prefix}LICENSES`, message: 'list at least one of meeting, webinar' });
    const hostAccount = account(raw, prefix, shared, issues);
    // The same user twice would let two "hosts" overlap on one Zoom licence.
    const id = `${hostAccount?.accountId ?? ''}:${user.toLowerCase()}`;
    if (users.has(id)) issues.push({ path: `${prefix}USER`, message: `same Zoom user as ${users.get(id)}` });
    users.set(id, `ZOOM_HOST_${n}_USER`);
    hosts.push({
      key: `host${n}`,
      label: text(raw, `${prefix}LABEL`) ?? `Zoom host ${n}`,
      user,
      formats: hostFormats,
      meetingCapacity: capacity(raw, `${prefix}MEETING_CAPACITY`, issues),
      webinarCapacity: capacity(raw, `${prefix}WEBINAR_CAPACITY`, issues),
      account: hostAccount,
    });
  }
  const legacyUser = text(raw, 'ZOOM_HOST_USER');
  if (hosts.length === 0 && legacyUser) {
    hosts.push({
      key: 'default',
      label: 'Zoom host',
      user: legacyUser,
      formats: formats(raw, 'ZOOM_HOST_LICENSES', issues),
      meetingCapacity: null,
      webinarCapacity: null,
      account: complete(shared),
    });
  }
  return { hosts, issues };
}

/** Hosts that can run `format` for about `expected` people (null = unknown), best first. */
export function suitableHosts(hosts: ZoomHostConfig[], format: LiveFormat, expected: number | null): ZoomHostConfig[] {
  const fits = (h: ZoomHostConfig) => {
    const cap = format === 'WEBINAR' ? h.webinarCapacity : h.meetingCapacity;
    return expected === null || cap === null || cap >= expected;
  };
  const candidates = hosts.filter((h) => h.formats.includes(format) && fits(h));
  // Meetings go to meeting-only hosts first, keeping webinar licences free for webinars.
  // Webinars go to the smallest webinar licence that fits.
  return candidates
    .map((h, i) => ({ h, i }))
    .sort((a, b) => {
      if (format === 'MEETING') {
        const wa = a.h.formats.includes('WEBINAR') ? 1 : 0;
        const wb = b.h.formats.includes('WEBINAR') ? 1 : 0;
        if (wa !== wb) return wa - wb;
      } else {
        const ca = a.h.webinarCapacity ?? Number.MAX_SAFE_INTEGER;
        const cb = b.h.webinarCapacity ?? Number.MAX_SAFE_INTEGER;
        if (ca !== cb) return ca - cb;
      }
      return a.i - b.i;
    })
    .map(({ h }) => h);
}

/** Development stand-ins when no host is configured: `count` hosts licensed for both formats. */
export function mockHosts(count: number): ZoomHostConfig[] {
  return Array.from({ length: count }, (_, i) => ({
    key: `mock${i + 1}`,
    label: `Mock host ${i + 1}`,
    user: `mock-host-${i + 1}@example.invalid`,
    formats: ['MEETING', 'WEBINAR'] as LiveFormat[],
    meetingCapacity: null,
    webinarCapacity: null,
    account: null,
  }));
}
