import { BadRequestException, ConflictException, Inject, Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import { type LiveFormat } from '@obgyn/types';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { AppConfigService } from '../config/app-config.service';
import { MemoryZoomCoordination, ZOOM_COORDINATION, type ZoomCoordination } from './zoom-coordination';
import { mockHosts, parseZoomHosts, type ZoomAccountConfig, type ZoomHostConfig } from './zoom-hosts';

/** Zoom rejects webhook deliveries older than this (replay protection). */
const WEBHOOK_MAX_AGE_MS = 5 * 60 * 1000;
/** Join signatures are valid this long (Zoom allows 30 min – 48 h). */
const SIGNATURE_TTL_SEC = 2 * 60 * 60;
const REQUEST_TIMEOUT_MS = 10_000;
/** A cached access token is renewed once it has less than this left (Zoom issues 1-hour tokens). */
const TOKEN_RENEW_MARGIN_MS = 5 * 60 * 1000;

export interface ZoomMeetingInput {
  topic: string;
  agenda?: string | null;
  startsAt: Date;
  durationMin: number;
}

/**
 * What the LMS records about a meeting or webinar it created: Zoom's id, plus the host user id
 * and creation time Zoom returned. Every change (update, delete, end) first reads the meeting
 * back from Zoom and goes ahead only if all three still match, so a meeting the LMS did not
 * create (or a Zoom id that was later reused) is never touched.
 */
export interface OwnedZoomMeeting {
  id: string;
  hostId: string | null;
  createdAt: Date | null;
}

export interface ZoomMeeting extends OwnedZoomMeeting {
  password: string;
}

/**
 * A meeting or webinar the instructor created in Zoom and pasted as a link, as Zoom describes
 * it (read with GET only). Nothing else about the meeting is kept.
 */
export interface LinkedZoomMeeting {
  meetingNumber: string;
  format: LiveFormat;
  /** The configured account that owns it, and that account's label (first host's label). */
  account: ZoomAccountConfig;
  accountLabel: string;
  topic: string | null;
  password: string;
  /** Next start and length when it has a fixed schedule; null for "no fixed time" meetings. */
  startsAt: Date | null;
  durationMin: number | null;
  waitingRoom: boolean;
  /** An instant meeting (type 1): Zoom deletes it once it ends, so the link can't be reused. */
  instant: boolean;
}

/**
 * Whether a pasted meeting is running, from GET /meetings/{id} (read only):
 *  - started: the host has started it, so participants can join;
 *  - waiting: it exists but the host hasn't started it (or has ended it);
 *  - gone: Zoom no longer has it (deleted, or an instant meeting that ended);
 *  - unknown: Zoom couldn't be asked, or doesn't say (webinars may not report a status).
 */
export type LinkedMeetingStatus = 'started' | 'waiting' | 'gone' | 'unknown';

/** How long one status answer is reused, so many learners joining cost one Zoom call. */
const LINKED_STATUS_TTL_MS = 10_000;

/** Zoom's answer to GET /meetings/{id} or /webinars/{id} (only the fields the LMS reads). */
interface ZoomMeetingDetails {
  id?: number | string;
  topic?: string;
  type?: number;
  start_time?: string;
  duration?: number;
  password?: string;
  /** Meetings: "waiting" until the host starts it, "started" while it runs. */
  status?: string;
  occurrences?: { start_time?: string; duration?: number; status?: string }[];
  settings?: { waiting_room?: boolean; approval_type?: number; meeting_authentication?: boolean; registrants_restrict_number?: number };
}

/** The meeting Zoom holds under this id is not one the LMS created: it is left untouched. */
export class ZoomNotOursError extends ConflictException {
  constructor() {
    super({ code: 'ZOOM_NOT_OURS' });
  }
}

/**
 * A Zoom call failed. Callers see the same ZOOM_UNAVAILABLE answer as before; `stage` and
 * `status` (never secrets or Zoom's response body) let the admin diagnostics say what to fix.
 */
export class ZoomCallError extends ServiceUnavailableException {
  constructor(
    readonly stage: 'token' | 'api',
    /** HTTP status from Zoom; null when Zoom couldn't be reached at all. */
    readonly zoomStatus: number | null,
  ) {
    super({ code: 'ZOOM_UNAVAILABLE' });
  }
}

/** Why the diagnostics check of a host failed, in words an admin can act on. */
export type ZoomCheckFailure = 'network' | 'credentials' | 'user' | 'userScope' | 'settingsScope' | 'other';

export class ZoomCheckError extends Error {
  constructor(readonly reason: ZoomCheckFailure, readonly status: number | null) {
    super(`Zoom host check failed: ${reason} (${status ?? 'no response'})`);
  }
}

/**
 * A host's Zoom calendar could not be read completely, so the host is not booked.
 * `floating`: the calendar was read, but it holds a recurring meeting or webinar with no fixed
 * time (Zoom types 3 and 6). Those can be started at any moment, so no slot on that host can be
 * shown to be free; retrying will not change that (unlike a failed read).
 */
export class ZoomCalendarUnknownError extends Error {
  constructor(
    message: string,
    readonly floating = false,
  ) {
    super(message);
  }
}

/** One entry of a host's Zoom calendar, as the list endpoints return it. Read, compared, discarded. */
interface ZoomCalendarEntry {
  id?: number | string;
  type?: number;
  start_time?: string;
  duration?: number;
  created_at?: string;
  status?: string;
}

/** Recurring meetings/webinars with a fixed time: their occurrences are read separately. */
const RECURRING_FIXED = new Set([8, 9]);
/** Recurring meetings/webinars with no fixed time: they may start at any moment. */
const RECURRING_NO_TIME = new Set([3, 6]);
/** Pages of 300 read per host and list before the calendar counts as unreadable. */
const CALENDAR_MAX_PAGES = 10;

/** What Zoom says a host user may do (diagnostics: GET /users/{id} and its settings). */
export interface ZoomHostCheck {
  /** Zoom user type 2+ (licensed). Basic (free) users are cut off at 40 minutes. */
  licensed: boolean;
  webinar: boolean;
  webinarCapacity: number | null;
  meetingCapacity: number | null;
}

/** Zoom's create answer: the id and passcode, plus the host and creation time kept as proof of ownership. */
interface CreatedBody {
  id: number | string;
  password?: string;
  host_id?: string;
  created_at?: string;
}

/** Zoom times are ISO 8601 in UTC ("2026-12-01T04:30:00Z"). */
function zoomTime(value: unknown): Date | null {
  if (typeof value !== 'string' || !value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

/**
 * Meeting SDK join signature (HS256 JWT signed with the SDK secret).
 * role 1 = host, 0 = attendee. https://developers.zoom.us/docs/meeting-sdk/auth/
 */
export function meetingSdkSignature(sdkKey: string, sdkSecret: string, meetingNumber: string, role: 0 | 1, nowSec = Math.floor(Date.now() / 1000)): string {
  const iat = nowSec - 30;
  const exp = iat + SIGNATURE_TTL_SEC;
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({ appKey: sdkKey, sdkKey, mn: meetingNumber, role, iat, exp, tokenExp: exp, video_webrtc_mode: 1 }));
  const signature = createHmac('sha256', sdkSecret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

/** Zoom webhook signature check: `v0=` + HMAC-SHA256(secret, `v0:{timestamp}:{raw body}`). */
export function verifyZoomWebhook(secret: string, rawBody: string, timestamp: string | undefined, signature: string | undefined, now = Date.now()): boolean {
  if (!timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  const sentAt = Number(timestamp) * 1000;
  if (Math.abs(now - sentAt) > WEBHOOK_MAX_AGE_MS) return false;
  const expected = `v0=${createHmac('sha256', secret).update(`v0:${timestamp}:${rawBody}`).digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Answer to Zoom's `endpoint.url_validation` challenge. */
export function zoomUrlValidation(secret: string, plainToken: string): { plainToken: string; encryptedToken: string } {
  return { plainToken, encryptedToken: createHmac('sha256', secret).update(plainToken).digest('hex') };
}

/**
 * Zoom REST API (Server-to-Server OAuth) and Meeting SDK signing, for every configured host and
 * account. Every secret stays here: the browser only ever receives a short-lived join signature
 * (and, for the host, a ZAK). Access tokens are cached per account in Redis (or memory), renewed
 * before they expire, and fetched by one process at a time.
 */
@Injectable()
export class ZoomClient {
  private readonly logger = new Logger(ZoomClient.name);
  private readonly store: ZoomCoordination;

  constructor(
    private readonly config: AppConfigService,
    @Optional() @Inject(ZOOM_COORDINATION) coordination?: ZoomCoordination,
  ) {
    this.store = coordination ?? new MemoryZoomCoordination();
  }

  /** Configured hosts (validateEnv parses them; tests may pass only the single-host values). */
  hosts(): ZoomHostConfig[] {
    const parsed = this.config.get('ZOOM_HOSTS');
    if (parsed) return parsed;
    const keys = ['ZOOM_ACCOUNT_ID', 'ZOOM_CLIENT_ID', 'ZOOM_CLIENT_SECRET', 'ZOOM_SDK_KEY', 'ZOOM_SDK_SECRET', 'ZOOM_WEBHOOK_SECRET_TOKEN', 'ZOOM_HOST_USER'] as const;
    return parseZoomHosts(Object.fromEntries(keys.map((k) => [k, this.config.get(k)]))).hosts;
  }

  /** Hosts with complete app credentials. */
  readyHosts(): ZoomHostConfig[] {
    return this.hosts().filter((h) => h.account);
  }

  /** At least one host can create real meetings. */
  get configured(): boolean {
    return this.readyHosts().length > 0;
  }

  /** ZOOM for real meetings; MOCK in development without credentials. Throws if neither is allowed. */
  provider(): 'ZOOM' | 'MOCK' {
    const mode = this.config.get('LIVE_PROVIDER');
    if (mode === 'zoom' || (mode === 'auto' && this.configured)) return 'ZOOM';
    if (this.config.isProduction) throw new ServiceUnavailableException({ code: 'ZOOM_NOT_CONFIGURED' });
    return 'MOCK';
  }

  /**
   * Hosts classes of this provider may be booked on. The mock books the configured hosts even
   * without credentials (so allocation behaves as in production), or stand-ins if there are none.
   */
  bookableHosts(provider: 'ZOOM' | 'MOCK'): ZoomHostConfig[] {
    if (provider === 'ZOOM') return this.readyHosts();
    // Numbered hosts are booked as configured. The older single ZOOM_HOST_USER (meetings only)
    // would leave the mock with one meeting host, so stand-ins are used instead.
    const hosts = this.hosts().filter((h) => h.key !== 'default');
    return hosts.length ? hosts : mockHosts(this.config.get('ZOOM_MOCK_HOSTS') ?? 3);
  }

  /** A host by its booking key (including the development stand-ins). */
  host(key: string): ZoomHostConfig | null {
    return this.hosts().find((h) => h.key === key) ?? mockHosts(10).find((h) => h.key === key) ?? null;
  }

  get sdkVersion(): string {
    return this.config.get('ZOOM_SDK_VERSION');
  }

  private account(host: ZoomHostConfig): ZoomAccountConfig {
    if (!host.account) throw new ServiceUnavailableException({ code: 'ZOOM_NOT_CONFIGURED' });
    return host.account;
  }

  sdkKey(host: ZoomHostConfig): string {
    return this.account(host).sdkKey;
  }

  signature(host: ZoomHostConfig, meetingNumber: string, asHost: boolean): string {
    const { sdkKey, sdkSecret } = this.account(host);
    return meetingSdkSignature(sdkKey, sdkSecret, meetingNumber, asHost ? 1 : 0);
  }

  /** Every webhook secret token in use (one per Zoom app sending events). */
  private webhookSecrets(): string[] {
    const secrets = this.hosts().map((h) => h.account?.webhookSecretToken);
    secrets.push(this.config.get('ZOOM_WEBHOOK_SECRET_TOKEN'));
    return [...new Set(secrets.filter((s): s is string => !!s))];
  }

  /** The secret token that signed this webhook delivery, or null if none did. */
  webhookSecret(rawBody: string, timestamp?: string, signature?: string): string | null {
    return this.webhookSecrets().find((secret) => verifyZoomWebhook(secret, rawBody, timestamp, signature)) ?? null;
  }

  verifyWebhook(rawBody: string, timestamp?: string, signature?: string): boolean {
    return this.webhookSecret(rawBody, timestamp, signature) !== null;
  }

  /** Zoom's endpoint validation, answered with the secret of the app that sent it. */
  urlValidation(plainToken: string, secret = this.webhookSecrets()[0]) {
    if (!secret) throw new ServiceUnavailableException({ code: 'ZOOM_NOT_CONFIGURED' });
    return zoomUrlValidation(secret, plainToken);
  }

  // ---- Meetings and webinars ----------------------------------------------------------------

  async create(host: ZoomHostConfig, format: LiveFormat, input: ZoomMeetingInput): Promise<ZoomMeeting> {
    const user = encodeURIComponent(host.user);
    const body =
      format === 'WEBINAR'
        ? await this.request<CreatedBody>(host, 'POST', `/users/${user}/webinars`, {
            ...this.scheduleBody(input),
            type: 5,
            settings: {
              host_video: true,
              panelists_video: true,
              // No Zoom registration: learners register in the LMS and join through it.
              approval_type: 2,
              audio: 'both',
              auto_recording: 'none',
              meeting_authentication: false,
              registrants_email_notification: false,
              practice_session: false,
              on_demand: false,
            },
          })
        : await this.request<CreatedBody>(host, 'POST', `/users/${user}/meetings`, {
            ...this.scheduleBody(input),
            type: 2,
            settings: {
              join_before_host: false,
              waiting_room: false,
              host_video: true,
              participant_video: false,
              mute_upon_entry: true,
              approval_type: 2,
              audio: 'both',
              auto_recording: 'none',
              meeting_authentication: false,
              registrants_email_notification: false,
              // Learners join only through the LMS, which knows who they are.
              private_meeting: true,
            },
          });
    return { id: String(body.id), password: body.password ?? '', hostId: body.host_id ?? null, createdAt: zoomTime(body.created_at) };
  }

  /** Reschedules a meeting the LMS created (checked first). One that is gone can't be changed. */
  async update(host: ZoomHostConfig, format: LiveFormat, meeting: OwnedZoomMeeting, input: ZoomMeetingInput): Promise<void> {
    if ((await this.confirmOwned(host, format, meeting)) === 'gone') throw new ConflictException({ code: 'ZOOM_MEETING_GONE' });
    await this.request(host, 'PATCH', this.path(format, meeting.id), this.scheduleBody(input));
  }

  /** Deletes a meeting the LMS created (checked first). Deleting one that is already gone is fine. */
  async remove(host: ZoomHostConfig, format: LiveFormat, meeting: OwnedZoomMeeting): Promise<void> {
    if ((await this.confirmOwned(host, format, meeting)) === 'gone') return;
    const query = format === 'WEBINAR' ? '?cancel_webinar_reminder=false' : '?schedule_for_reminder=false';
    await this.request(host, 'DELETE', `${this.path(format, meeting.id)}${query}`, undefined, [404]);
  }

  /** Ends a meeting the LMS created for everyone (checked first; no error if it isn't running). */
  async end(host: ZoomHostConfig, format: LiveFormat, meeting: OwnedZoomMeeting): Promise<void> {
    if ((await this.confirmOwned(host, format, meeting)) === 'gone') return;
    await this.request(host, 'PUT', `${this.path(format, meeting.id)}/status`, { action: 'end' }, [400, 404]);
  }

  /**
   * Ownership check before any change: reads the meeting (GET only) and compares its id, host
   * user id and creation time with what Zoom returned when the LMS created it. A meeting that
   * no longer exists is `gone`. Anything else, including a class with no recorded creation,
   * throws ZoomNotOursError and nothing is changed.
   */
  private async confirmOwned(host: ZoomHostConfig, format: LiveFormat, meeting: OwnedZoomMeeting): Promise<'owned' | 'gone'> {
    if (!meeting.id || !meeting.hostId || !meeting.createdAt) return this.notOurs(host, 'no record of the LMS creating it');
    const res = await this.call(host, 'GET', this.path(format, meeting.id));
    if (res.status === 404) return 'gone';
    if (!res.ok) this.fail(host, 'GET', this.path(format, meeting.id), res.status);
    const found = (await res.json().catch(() => null)) as { id?: number | string; host_id?: string; created_at?: string } | null;
    const createdAt = zoomTime(found?.created_at);
    if (
      String(found?.id ?? '') !== meeting.id ||
      found?.host_id !== meeting.hostId ||
      !createdAt ||
      createdAt.getTime() !== meeting.createdAt.getTime()
    ) {
      return this.notOurs(host, 'Zoom reports a different host or creation time');
    }
    return 'owned';
  }

  private notOurs(host: ZoomHostConfig, why: string): never {
    // No meeting details in the log: only which host, and why nothing was changed.
    this.logger.warn(`Refused to change a Zoom ${host.key} meeting the LMS did not create (${why})`);
    throw new ZoomNotOursError();
  }

  // ---- Read-only calendar check ------------------------------------------------------------

  /**
   * Whether the host user already has a meeting or webinar in Zoom (scheduled outside the LMS)
   * that overlaps `slot`. Only GET requests; only ids, start times and durations are looked at,
   * in memory, and nothing is stored or logged. Meetings the LMS created are skipped (`ours`):
   * the LMS's own bookings already cover them.
   *
   * `slot` already ends with the changeover buffer; `bufferMs` is also kept after each of the
   * host's own meetings. Throws ZoomCalendarUnknownError when the calendar can't be read
   * completely (Zoom error, missing scope, unparseable entry, or a recurring meeting with no
   * fixed time, which may start at any moment): the caller then doesn't book this host.
   */
  async calendarClash(
    host: ZoomHostConfig,
    slot: { startsAt: Date; endsAt: Date },
    bufferMs: number,
    ours: (entries: { id: string; createdAt: Date | null }[]) => Promise<Set<string>>,
    now = new Date(),
  ): Promise<boolean> {
    const user = encodeURIComponent(host.user);
    const meetings = await this.listCalendar(host, `/users/${user}/meetings`, 'meetings', { type: 'upcoming' }, true);
    // A user configured for meetings only may still hold a Webinars licence (and webinars), so
    // webinars are read for every host. Zoom answers 400/404 for a user without the licence;
    // that means "no webinars" only for hosts not configured for webinars.
    const webinars = await this.listCalendar(host, `/users/${user}/webinars`, 'webinars', {}, host.formats.includes('WEBINAR'));
    const entries = [...meetings.map((e) => ({ e, format: 'MEETING' as const })), ...webinars.map((e) => ({ e, format: 'WEBINAR' as const }))];

    const keyed = entries.map(({ e, format }) => ({ id: e.id === undefined ? '' : String(e.id), createdAt: zoomTime(e.created_at), e, format }));
    const mine = await ours(keyed.filter((k) => k.id).map(({ id, createdAt }) => ({ id, createdAt })));

    for (const { id, e, format } of keyed) {
      if (id && mine.has(id)) continue;
      if (RECURRING_NO_TIME.has(e.type ?? 0)) {
        throw new ZoomCalendarUnknownError(`a recurring ${format === 'WEBINAR' ? 'webinar' : 'meeting'} with no fixed time`, true);
      }
      const windows = RECURRING_FIXED.has(e.type ?? 0) ? await this.occurrences(host, format, id) : [this.window(e)];
      for (const w of windows) {
        const live = e.status === 'started' || e.type === 1;
        const end = live ? Math.max(w.end, now.getTime()) : w.end;
        if (w.start < slot.endsAt.getTime() && end + bufferMs > slot.startsAt.getTime()) return true;
      }
    }
    return false;
  }

  /**
   * Diagnostics: how many recurring meetings and webinars with no fixed time the host has
   * (counts only; nothing about them is returned or stored). GET only.
   */
  async floatingEntries(host: ZoomHostConfig): Promise<{ meetings: number; webinars: number }> {
    const user = encodeURIComponent(host.user);
    const meetings = await this.listCalendar(host, `/users/${user}/meetings`, 'meetings', { type: 'upcoming' }, true);
    const webinars = await this.listCalendar(host, `/users/${user}/webinars`, 'webinars', {}, host.formats.includes('WEBINAR'));
    const count = (list: ZoomCalendarEntry[]) => list.filter((e) => RECURRING_NO_TIME.has(e.type ?? 0)).length;
    return { meetings: count(meetings), webinars: count(webinars) };
  }

  /** All pages of one calendar list (GET only). */
  private async listCalendar(host: ZoomHostConfig, path: string, key: 'meetings' | 'webinars', query: Record<string, string>, required: boolean): Promise<ZoomCalendarEntry[]> {
    const out: ZoomCalendarEntry[] = [];
    let token = '';
    for (let page = 0; page < CALENDAR_MAX_PAGES; page++) {
      const params = new URLSearchParams({ ...query, page_size: '300', ...(token ? { next_page_token: token } : {}) });
      const res = await this.call(host, 'GET', `${path}?${params}`).catch(() => null);
      if (!res) throw new ZoomCalendarUnknownError('Zoom could not be reached');
      if (!required && page === 0 && (res.status === 400 || res.status === 404)) return [];
      if (!res.ok) {
        this.logger.warn(`Could not read the Zoom calendar of ${host.key} (${res.status} on ${key})`);
        throw new ZoomCalendarUnknownError(`Zoom answered ${res.status}`);
      }
      const body = (await res.json().catch(() => null)) as ({ next_page_token?: string } & Record<string, unknown>) | null;
      const items = body?.[key];
      if (!Array.isArray(items)) throw new ZoomCalendarUnknownError('unexpected answer');
      out.push(...(items as ZoomCalendarEntry[]));
      token = body?.next_page_token ?? '';
      if (!token) return out;
    }
    throw new ZoomCalendarUnknownError('too many meetings to check');
  }

  /** The upcoming occurrences of a recurring meeting or webinar with a fixed time (GET only). */
  private async occurrences(host: ZoomHostConfig, format: LiveFormat, id: string): Promise<{ start: number; end: number }[]> {
    if (!id) throw new ZoomCalendarUnknownError('an entry without an id');
    const res = await this.call(host, 'GET', this.path(format, id)).catch(() => null);
    if (!res?.ok) throw new ZoomCalendarUnknownError(`Zoom answered ${res?.status ?? 'nothing'}`);
    const body = (await res.json().catch(() => null)) as { occurrences?: ZoomCalendarEntry[] } | null;
    if (!Array.isArray(body?.occurrences)) throw new ZoomCalendarUnknownError('a recurring meeting without occurrences');
    return body.occurrences.filter((o) => o.status !== 'deleted').map((o) => this.window(o));
  }

  private window(e: ZoomCalendarEntry): { start: number; end: number } {
    const start = zoomTime(e.start_time);
    if (!start || typeof e.duration !== 'number' || e.duration < 0) throw new ZoomCalendarUnknownError('an entry without a start time or duration');
    return { start: start.getTime(), end: start.getTime() + e.duration * 60_000 };
  }

  // ---- Pasted links (meetings created in Zoom by the instructor): read only ----------------

  /** Every configured Zoom account once, labelled with its first host's label. */
  accounts(): { account: ZoomAccountConfig; label: string }[] {
    const seen = new Map<string, { account: ZoomAccountConfig; label: string }>();
    for (const host of this.readyHosts()) {
      if (host.account && !seen.has(host.account.accountId)) seen.set(host.account.accountId, { account: host.account, label: host.label });
    }
    return [...seen.values()];
  }

  /** The configured account with this id (for a class's saved zoomAccountId). */
  accountById(accountId: string | null): ZoomAccountConfig | null {
    return this.accounts().find((a) => a.account.accountId === accountId)?.account ?? null;
  }

  /**
   * Finds the meeting or webinar behind a pasted link in the configured Zoom accounts and reads
   * what joining needs. GET /meetings/{id}, then GET /webinars/{id}, per account; nothing is
   * created or changed. Refuses meetings learners couldn't join from the LMS:
   *  - ZOOM_LINK_NOT_FOUND: no configured account has it (deleted, a typo, or another account);
   *  - ZOOM_REGISTRATION_ON: Zoom registration is on (the LMS does registration itself);
   *  - ZOOM_AUTH_REQUIRED: "only authenticated users" (learners don't sign in to Zoom).
   */
  async findLinkedMeeting(meetingNumber: string, now = new Date()): Promise<LinkedZoomMeeting> {
    const accounts = this.accounts();
    if (accounts.length === 0) throw new ServiceUnavailableException({ code: 'ZOOM_NOT_CONFIGURED' });
    let unreachable = false;
    for (const { account, label } of accounts) {
      const reader: ZoomHostConfig = { key: `account:${account.accountId.slice(-4)}`, label, user: '', formats: ['MEETING', 'WEBINAR'], meetingCapacity: null, webinarCapacity: null, account };
      for (const format of ['MEETING', 'WEBINAR'] as const) {
        let details: ZoomMeetingDetails | undefined;
        try {
          // 404 (3001 "does not exist") and 400 (e.g. "not a webinar") mean: not here.
          details = await this.request<ZoomMeetingDetails | undefined>(reader, 'GET', this.path(format, meetingNumber), undefined, [400, 404]);
        } catch {
          unreachable = true;
          continue;
        }
        if (!details) continue;
        const settings = details.settings ?? {};
        if (settings.approval_type === 0 || settings.approval_type === 1) throw new BadRequestException({ code: 'ZOOM_REGISTRATION_ON', format });
        if (settings.meeting_authentication === true) throw new BadRequestException({ code: 'ZOOM_AUTH_REQUIRED', format });
        const next = this.nextOccurrence(details, now);
        return {
          meetingNumber,
          format,
          account,
          accountLabel: label,
          topic: details.topic?.trim() || null,
          password: details.password ?? '',
          startsAt: next?.start ?? null,
          durationMin: next?.durationMin ?? null,
          waitingRoom: settings.waiting_room === true,
          instant: details.type === 1,
        };
      }
    }
    if (unreachable) throw new ServiceUnavailableException({ code: 'ZOOM_UNAVAILABLE' });
    throw new BadRequestException({ code: 'ZOOM_LINK_NOT_FOUND' });
  }

  /** Fixed-time meetings: the start (the next occurrence for recurring ones). */
  private nextOccurrence(details: ZoomMeetingDetails, now: Date): { start: Date; durationMin: number | null } | null {
    if (RECURRING_NO_TIME.has(details.type ?? 0)) return null;
    if (RECURRING_FIXED.has(details.type ?? 0) && Array.isArray(details.occurrences)) {
      const upcoming = details.occurrences
        .filter((o) => o.status !== 'deleted')
        .map((o) => ({ start: zoomTime(o.start_time), durationMin: typeof o.duration === 'number' ? o.duration : null }))
        .filter((o): o is { start: Date; durationMin: number | null } => !!o.start && o.start.getTime() + (o.durationMin ?? 0) * 60_000 > now.getTime())
        .sort((a, b) => a.start.getTime() - b.start.getTime());
      if (upcoming[0]) return upcoming[0];
    }
    const start = zoomTime(details.start_time);
    return start ? { start, durationMin: typeof details.duration === 'number' ? details.duration : null } : null;
  }

  private readonly statusCache = new Map<string, { status: LinkedMeetingStatus; at: number }>();

  /**
   * Is the pasted meeting running? One GET of the meeting (or webinar) in its owning account;
   * the answer is reused for LINKED_STATUS_TTL_MS. Never throws: trouble reaching Zoom is
   * 'unknown', so callers decide whether that blocks anything.
   */
  async linkedMeetingStatus(account: ZoomAccountConfig, format: LiveFormat, meetingNumber: string, fresh = false): Promise<LinkedMeetingStatus> {
    const key = `${account.accountId}:${format}:${meetingNumber}`;
    const cached = this.statusCache.get(key);
    if (!fresh && cached && Date.now() - cached.at < LINKED_STATUS_TTL_MS) return cached.status;
    const reader: ZoomHostConfig = { key: `account:${account.accountId.slice(-4)}`, label: '', user: '', formats: ['MEETING', 'WEBINAR'], meetingCapacity: null, webinarCapacity: null, account };
    let status: LinkedMeetingStatus;
    try {
      // 404 (3001 "does not exist") and 400: Zoom no longer has it.
      const details = await this.request<ZoomMeetingDetails | undefined>(reader, 'GET', this.path(format, meetingNumber), undefined, [400, 404]);
      if (!details) status = 'gone';
      else if (details.status === 'started') status = 'started';
      else if (details.status === 'waiting') status = 'waiting';
      else status = 'unknown';
    } catch (error) {
      this.logger.warn(`Could not read the status of a linked Zoom ${format.toLowerCase()}: ${error instanceof ZoomCallError ? `${error.stage} ${error.zoomStatus ?? 'network'}` : 'error'}`);
      status = 'unknown';
    }
    if (this.statusCache.size > 500) this.statusCache.clear();
    this.statusCache.set(key, { status, at: Date.now() });
    return status;
  }

  /** Meeting SDK key and join signature from a given account (pasted-link classes). */
  accountSignature(account: ZoomAccountConfig, meetingNumber: string): { sdkKey: string; signature: string } {
    return { sdkKey: account.sdkKey, signature: meetingSdkSignature(account.sdkKey, account.sdkSecret, meetingNumber, 0) };
  }

  /** The host user's ZAK token: lets the instructor start the meeting or webinar as host. */
  async hostZak(host: ZoomHostConfig): Promise<string> {
    const body = await this.request<{ token: string }>(host, 'GET', `/users/${encodeURIComponent(host.user)}/token?type=zak`);
    return body.token;
  }

  /** What Zoom reports for this host user: licence type and webinar add-on (diagnostics). */
  async checkHost(host: ZoomHostConfig): Promise<ZoomHostCheck> {
    const user = encodeURIComponent(host.user);
    /** Each step's failure as something the admin can fix (read-only calls only). */
    const step = async <T>(kind: 'user' | 'settings', run: () => Promise<T>): Promise<T> => {
      try {
        return await run();
      } catch (error) {
        if (!(error instanceof ZoomCallError)) throw new ZoomCheckError('other', null);
        if (error.zoomStatus === null) throw new ZoomCheckError('network', null);
        if (error.stage === 'token') throw new ZoomCheckError('credentials', error.zoomStatus);
        // Zoom answers 400/404 "User does not exist" for an unknown user (or one in another account).
        if (kind === 'user' && (error.zoomStatus === 404 || error.zoomStatus === 400)) throw new ZoomCheckError('user', error.zoomStatus);
        // 401 after a fresh token, or 403: the app lacks the scope for this call.
        if (error.zoomStatus === 401 || error.zoomStatus === 403) throw new ZoomCheckError(kind === 'user' ? 'userScope' : 'settingsScope', error.zoomStatus);
        throw new ZoomCheckError('other', error.zoomStatus);
      }
    };
    const profile = await step('user', () => this.request<{ type?: number }>(host, 'GET', `/users/${user}`));
    const settings = await step('settings', () =>
      this.request<{ feature?: { webinar?: boolean; webinar_capacity?: number; meeting_capacity?: number } }>(host, 'GET', `/users/${user}/settings`),
    );
    return {
      licensed: (profile?.type ?? 1) >= 2,
      webinar: settings?.feature?.webinar === true,
      webinarCapacity: settings?.feature?.webinar_capacity ?? null,
      meetingCapacity: settings?.feature?.meeting_capacity ?? null,
    };
  }

  private path(format: LiveFormat, id: string): string {
    return `/${format === 'WEBINAR' ? 'webinars' : 'meetings'}/${encodeURIComponent(id)}`;
  }

  private scheduleBody(input: ZoomMeetingInput) {
    return {
      topic: input.topic.slice(0, 200),
      agenda: (input.agenda ?? '').slice(0, 2000),
      // UTC ("yyyy-MM-ddTHH:mm:ssZ"); Zoom shows it in each participant's own time zone.
      start_time: input.startsAt.toISOString().replace(/\.\d{3}Z$/, 'Z'),
      duration: input.durationMin,
      timezone: 'Asia/Kolkata',
    };
  }

  // ---- Access tokens (one per account, shared by every API process) --------------------------

  private tokenKey(account: ZoomAccountConfig): string {
    // The client id is part of the key: a rotated app gets a fresh token. No secret is stored in the key.
    const id = createHash('sha256').update(`${account.accountId}:${account.clientId}`).digest('hex').slice(0, 24);
    return `zoom:token:${id}`;
  }

  private async cachedToken(key: string): Promise<string | null> {
    const raw = await this.store.get(key);
    if (!raw) return null;
    try {
      const { value, expiresAt } = JSON.parse(raw) as { value: string; expiresAt: number };
      return expiresAt - Date.now() > TOKEN_RENEW_MARGIN_MS ? value : null;
    } catch {
      return null;
    }
  }

  /** A valid access token for the host's account: cached, renewed before it expires. */
  async accessToken(host: ZoomHostConfig, force = false): Promise<string> {
    const account = this.account(host);
    const key = this.tokenKey(account);
    if (!force) {
      const cached = await this.cachedToken(key);
      if (cached) return cached;
    }
    // One process renews; the others wait for it and read the new token.
    const release = await this.store.lock(`${key}:renew`, REQUEST_TIMEOUT_MS + 2_000, REQUEST_TIMEOUT_MS + 2_000);
    try {
      if (!force || !release) {
        const cached = await this.cachedToken(key);
        if (cached) return cached;
      }
      const token = await this.fetchToken(account);
      const expiresAt = Date.now() + token.expiresIn * 1000;
      await this.store.set(key, JSON.stringify({ value: token.value, expiresAt }), Math.max(1000, expiresAt - Date.now()));
      return token.value;
    } finally {
      await release?.();
    }
  }

  private async fetchToken(account: ZoomAccountConfig): Promise<{ value: string; expiresIn: number }> {
    const url = new URL(this.config.get('ZOOM_OAUTH_URL'));
    url.searchParams.set('grant_type', 'account_credentials');
    url.searchParams.set('account_id', account.accountId);
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${account.clientId}:${account.clientSecret}`).toString('base64')}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).catch(() => null);
    if (!res?.ok) {
      // The response body may echo request details; log the status only.
      this.logger.error(`Zoom OAuth token request failed (${res?.status ?? 'network error'})`);
      throw new ZoomCallError('token', res?.status ?? null);
    }
    const body = (await res.json()) as { access_token: string; expires_in: number };
    return { value: body.access_token, expiresIn: body.expires_in };
  }

  /** One Zoom API call with the host's account token (renewed once on 401). Throws only on network errors. */
  private async call(host: ZoomHostConfig, method: string, path: string, body?: unknown): Promise<Response> {
    const send = async (force: boolean) =>
      fetch(`${this.config.get('ZOOM_API_BASE_URL')}${path}`, {
        method,
        headers: { authorization: `Bearer ${await this.accessToken(host, force)}`, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }).catch(() => null);
    let res = await send(false);
    if (res?.status === 401) {
      // Token revoked or the app's secret rotated: get a new one once.
      res = await send(true);
    }
    if (!res) {
      this.logger.error(`Zoom ${method} ${path.split('?')[0]} failed (network error) on ${host.key}`);
      throw new ZoomCallError('api', null);
    }
    return res;
  }

  private fail(host: ZoomHostConfig, method: string, path: string, status: number): never {
    this.logger.error(`Zoom ${method} ${path.split('?')[0]} failed (${status}) on ${host.key}`);
    throw new ZoomCallError('api', status);
  }

  private async request<T = unknown>(host: ZoomHostConfig, method: string, path: string, body?: unknown, okStatuses: number[] = []): Promise<T> {
    const res = await this.call(host, method, path, body);
    if (okStatuses.includes(res.status)) return undefined as T;
    if (!res.ok) this.fail(host, method, path, res.status);
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }
}
