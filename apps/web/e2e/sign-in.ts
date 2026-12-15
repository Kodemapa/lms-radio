import { expect, type APIRequestContext } from '@playwright/test';
import { createHash } from 'node:crypto';

/**
 * One stable device per test account (a UUID derived from the email), so repeated runs
 * don't count as new devices and trip MAX_DEVICES_PER_USER (403 DEVICE_LIMIT).
 */
export function testDeviceId(identifier: string): string {
  const hex = createHash('sha256').update(`e2e-device:${identifier}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Password sign-in through the web BFF; the session cookies land on `request`'s context. */
export async function signIn(request: APIRequestContext, identifier?: string, password?: string): Promise<void> {
  const res = await request.post('/api/auth/login', {
    data: { identifier, password, deviceId: testDeviceId(identifier ?? '') },
  });
  expect(res.ok(), `sign in: ${res.status()}`).toBeTruthy();
}
