import { fakeConfig } from '../test-utils';
import { MediaSignerService } from './media-signer.service';

const ASSET = '6f1c2a3b-0000-4000-8000-000000000001';
const SESSION = '6f1c2a3b-0000-4000-8000-000000000002';

describe('MediaSignerService', () => {
  const signer = new MediaSignerService(fakeConfig());
  const now = Date.UTC(2026, 0, 1);

  it('round-trips a fresh grant', () => {
    const { token } = signer.grant(ASSET, SESSION, now);
    expect(signer.verifyToken(token, now + 1000)).toEqual({ assetId: ASSET, sessionId: SESSION, expiresAt: now / 1000 + 300 });
  });

  it('issues opaque tokens that reveal no ids and differ every time', () => {
    const a = signer.grant(ASSET, SESSION, now).token;
    const b = signer.grant(ASSET, SESSION, now).token;
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
    for (const token of [a, b]) {
      const decoded = Buffer.from(token, 'base64url').toString('hex');
      expect(decoded).not.toContain(ASSET.replace(/-/g, ''));
      expect(decoded).not.toContain(SESSION.replace(/-/g, ''));
      expect(token).not.toContain('6f1c2a3b');
    }
  });

  it('never issues grants longer than 5 minutes', () => {
    const generous = new MediaSignerService(fakeConfig({ MEDIA_URL_TTL_SECONDS: 3600 }));
    const { expiresAt, token } = generous.grant(ASSET, SESSION, now);
    expect(expiresAt - now / 1000).toBe(300);
    expect(generous.verifyToken(token, now + 301_000)).toBeNull();
  });

  it('rejects expired tokens', () => {
    const { token } = signer.grant(ASSET, SESSION, now);
    expect(signer.verifyToken(token, now + 301_000)).toBeNull();
  });

  it('rejects any altered byte', () => {
    const { token } = signer.grant(ASSET, SESSION, now);
    const raw = Buffer.from(token, 'base64url');
    for (const index of [0, 5, 20, raw.length - 1]) {
      const altered = Buffer.from(raw);
      altered.writeUInt8(altered.readUInt8(index) ^ 0x01, index);
      expect(signer.verifyToken(altered.toString('base64url'), now)).toBeNull();
    }
  });

  it('rejects malformed tokens and tokens from another secret', () => {
    const other = new MediaSignerService(fakeConfig({ MEDIA_SIGNING_SECRET: 'x'.repeat(48) }));
    expect(signer.verifyToken(other.grant(ASSET, SESSION, now).token, now)).toBeNull();
    expect(signer.verifyToken('garbage', now)).toBeNull();
    expect(signer.verifyToken('', now)).toBeNull();
    expect(signer.verifyToken(`${signer.grant(ASSET, SESSION, now).token}.x`, now)).toBeNull();
  });
});
