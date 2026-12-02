import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppConfigService } from '../config/app-config.service';

/** Zoom rejects webhook deliveries older than this (replay protection). */
const WEBHOOK_MAX_AGE_MS = 5 * 60 * 1000;
/** Join signatures are valid this long (Zoom allows 30 min – 48 h). */
const SIGNATURE_TTL_SEC = 2 * 60 * 60;
const REQUEST_TIMEOUT_MS = 10_000;

export interface ZoomMeetingInput {
  topic: string;
  agenda?: string | null;
  startsAt: Date;
  durationMin: number;
}

export interface ZoomMeeting {
  id: string;
  password: string;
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
 * Zoom REST API (Server-to-Server OAuth) and Meeting SDK signing. Every secret stays here:
 * the browser only ever receives a short-lived join signature (and, for the host, a ZAK).
 */
@Injectable()
export class ZoomClient {
  private readonly logger = new Logger(ZoomClient.name);
  private token: { value: string; expiresAt: number } | null = null;

  constructor(private readonly config: AppConfigService) {}

  /** Every credential needed for real meetings is present. */
  get configured(): boolean {
    return (
      !!this.config.get('ZOOM_ACCOUNT_ID') &&
      !!this.config.get('ZOOM_CLIENT_ID') &&
      !!this.config.get('ZOOM_CLIENT_SECRET') &&
      !!this.config.get('ZOOM_SDK_KEY') &&
      !!this.config.get('ZOOM_SDK_SECRET') &&
      !!this.config.get('ZOOM_WEBHOOK_SECRET_TOKEN') &&
      !!this.config.get('ZOOM_HOST_USER')
    );
  }

  /** ZOOM for real meetings; MOCK in development without credentials. Throws if neither is allowed. */
  provider(): 'ZOOM' | 'MOCK' {
    const mode = this.config.get('LIVE_PROVIDER');
    if (mode === 'zoom' || (mode === 'auto' && this.configured)) return 'ZOOM';
    if (this.config.isProduction) throw new ServiceUnavailableException({ code: 'ZOOM_NOT_CONFIGURED' });
    return 'MOCK';
  }

  get sdkVersion(): string {
    return this.config.get('ZOOM_SDK_VERSION');
  }

  get sdkKey(): string {
    return this.config.get('ZOOM_SDK_KEY') ?? '';
  }

  signature(meetingNumber: string, host: boolean): string {
    const key = this.config.get('ZOOM_SDK_KEY');
    const secret = this.config.get('ZOOM_SDK_SECRET');
    if (!key || !secret) throw new ServiceUnavailableException({ code: 'ZOOM_NOT_CONFIGURED' });
    return meetingSdkSignature(key, secret, meetingNumber, host ? 1 : 0);
  }

  verifyWebhook(rawBody: string, timestamp?: string, signature?: string): boolean {
    const secret = this.config.get('ZOOM_WEBHOOK_SECRET_TOKEN');
    return !!secret && verifyZoomWebhook(secret, rawBody, timestamp, signature);
  }

  urlValidation(plainToken: string) {
    const secret = this.config.get('ZOOM_WEBHOOK_SECRET_TOKEN');
    if (!secret) throw new ServiceUnavailableException({ code: 'ZOOM_NOT_CONFIGURED' });
    return zoomUrlValidation(secret, plainToken);
  }

  async createMeeting(input: ZoomMeetingInput): Promise<ZoomMeeting> {
    const host = encodeURIComponent(this.config.get('ZOOM_HOST_USER') ?? 'me');
    const body = await this.request<{ id: number | string; password?: string }>('POST', `/users/${host}/meetings`, {
      ...this.meetingBody(input),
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
    return { id: String(body.id), password: body.password ?? '' };
  }

  async updateMeeting(meetingId: string, input: ZoomMeetingInput): Promise<void> {
    await this.request('PATCH', `/meetings/${encodeURIComponent(meetingId)}`, this.meetingBody(input));
  }

  /** Deleting a meeting that is already gone is fine. */
  async deleteMeeting(meetingId: string): Promise<void> {
    await this.request('DELETE', `/meetings/${encodeURIComponent(meetingId)}?schedule_for_reminder=false`, undefined, [404]);
  }

  /** Ends the meeting for everyone (no error if it isn't running). */
  async endMeeting(meetingId: string): Promise<void> {
    await this.request('PUT', `/meetings/${encodeURIComponent(meetingId)}/status`, { action: 'end' }, [400, 404]);
  }

  /** The host's ZAK token: lets the instructor start the meeting as host from the browser. */
  async hostZak(): Promise<string> {
    const host = encodeURIComponent(this.config.get('ZOOM_HOST_USER') ?? 'me');
    const body = await this.request<{ token: string }>('GET', `/users/${host}/token?type=zak`);
    return body.token;
  }

  private meetingBody(input: ZoomMeetingInput) {
    return {
      topic: input.topic.slice(0, 200),
      agenda: (input.agenda ?? '').slice(0, 2000),
      // UTC ("yyyy-MM-ddTHH:mm:ssZ"); Zoom shows it in each participant's own time zone.
      start_time: input.startsAt.toISOString().replace(/\.\d{3}Z$/, 'Z'),
      duration: input.durationMin,
      timezone: 'Asia/Kolkata',
    };
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const accountId = this.config.get('ZOOM_ACCOUNT_ID');
    const clientId = this.config.get('ZOOM_CLIENT_ID');
    const clientSecret = this.config.get('ZOOM_CLIENT_SECRET');
    if (!accountId || !clientId || !clientSecret) throw new ServiceUnavailableException({ code: 'ZOOM_NOT_CONFIGURED' });
    const url = new URL(this.config.get('ZOOM_OAUTH_URL'));
    url.searchParams.set('grant_type', 'account_credentials');
    url.searchParams.set('account_id', accountId);
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).catch(() => null);
    if (!res?.ok) {
      // The response body may echo request details; log the status only.
      this.logger.error(`Zoom OAuth token request failed (${res?.status ?? 'network error'})`);
      throw new ServiceUnavailableException({ code: 'ZOOM_UNAVAILABLE' });
    }
    const body = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
    return body.access_token;
  }

  private async request<T = unknown>(method: string, path: string, body?: unknown, okStatuses: number[] = []): Promise<T> {
    const send = async () =>
      fetch(`${this.config.get('ZOOM_API_BASE_URL')}${path}`, {
        method,
        headers: { authorization: `Bearer ${await this.accessToken()}`, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }).catch(() => null);
    let res = await send();
    if (res?.status === 401) {
      // Token revoked or rotated early: get a new one once.
      this.token = null;
      res = await send();
    }
    if (!res) {
      this.logger.error(`Zoom ${method} ${path.split('?')[0]} failed (network error)`);
      throw new ServiceUnavailableException({ code: 'ZOOM_UNAVAILABLE' });
    }
    if (okStatuses.includes(res.status)) return undefined as T;
    if (!res.ok) {
      this.logger.error(`Zoom ${method} ${path.split('?')[0]} failed (${res.status})`);
      throw new ServiceUnavailableException({ code: 'ZOOM_UNAVAILABLE' });
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }
}
