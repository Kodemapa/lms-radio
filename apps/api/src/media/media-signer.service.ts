import { Injectable } from '@nestjs/common';
import { MAX_SIGNED_URL_TTL_SECONDS } from '@obgyn/types';
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { AppConfigService } from '../config/app-config.service';

export interface MediaGrant {
  assetId: string;
  sessionId: string;
  /** Unix epoch seconds. */
  expiresAt: number;
}

export interface IssuedGrant extends MediaGrant {
  /** Opaque URL-safe token carrying the grant, encrypted and authenticated. */
  token: string;
}

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** asset (16) + session (16) + expiry (4) */
const PAYLOAD_BYTES = 36;
const TOKEN_BYTES = 1 + IV_BYTES + PAYLOAD_BYTES + TAG_BYTES;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Media grants as opaque tokens (CLAUDE.md rule 2). A grant names the asset, the session it
 * was issued to, and an expiry no more than 5 minutes out. The token is AES-256-GCM
 * encrypted, so a shared link reveals no asset id, session, storage path or expiry, and any
 * change to it makes it invalid. Each token is different even for the same grant.
 */
@Injectable()
export class MediaSignerService {
  private readonly key: Buffer;

  constructor(private readonly config: AppConfigService) {
    // A key of its own, derived from the signing secret, so no other signature can be reused.
    this.key = Buffer.from(
      hkdfSync('sha256', config.get('MEDIA_SIGNING_SECRET'), 'elms-media', 'media-grant-token-v1', 32),
    );
  }

  get ttlSeconds(): number {
    return Math.min(this.config.get('MEDIA_URL_TTL_SECONDS'), MAX_SIGNED_URL_TTL_SECONDS);
  }

  grant(assetId: string, sessionId: string, now = Date.now()): IssuedGrant {
    if (!UUID.test(assetId) || !UUID.test(sessionId)) throw new Error('Media grants need UUIDs');
    const expiresAt = Math.floor(now / 1000) + this.ttlSeconds;
    const payload = Buffer.alloc(PAYLOAD_BYTES);
    Buffer.from(assetId.replace(/-/g, ''), 'hex').copy(payload, 0);
    Buffer.from(sessionId.replace(/-/g, ''), 'hex').copy(payload, 16);
    payload.writeUInt32BE(expiresAt, 32);

    const iv = randomBytes(IV_BYTES);
    const header = Buffer.from([VERSION]);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(header);
    const sealed = Buffer.concat([cipher.update(payload), cipher.final()]);
    const token = Buffer.concat([header, iv, sealed, cipher.getAuthTag()]).toString('base64url');
    return { assetId, sessionId, expiresAt, token };
  }

  /** Opens a token. Returns null when it is malformed, altered, forged or expired. */
  verifyToken(token: string, now = Date.now()): MediaGrant | null {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
    const raw = Buffer.from(token, 'base64url');
    if (raw.length !== TOKEN_BYTES || raw[0] !== VERSION) return null;
    const header = raw.subarray(0, 1);
    const iv = raw.subarray(1, 1 + IV_BYTES);
    const sealed = raw.subarray(1 + IV_BYTES, TOKEN_BYTES - TAG_BYTES);
    const tag = raw.subarray(TOKEN_BYTES - TAG_BYTES);

    let payload: Buffer;
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
      decipher.setAAD(header);
      decipher.setAuthTag(tag);
      payload = Buffer.concat([decipher.update(sealed), decipher.final()]);
    } catch {
      return null;
    }

    const expiresAt = payload.readUInt32BE(32);
    const nowSeconds = Math.floor(now / 1000);
    if (expiresAt <= nowSeconds || expiresAt - nowSeconds > MAX_SIGNED_URL_TTL_SECONDS) return null;
    return { assetId: toUuid(payload.subarray(0, 16)), sessionId: toUuid(payload.subarray(16, 32)), expiresAt };
  }
}

function toUuid(bytes: Buffer): string {
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
