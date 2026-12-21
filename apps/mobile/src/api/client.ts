import { AUTH_ERROR_CODES, TokenPairSchema, type TokenPair } from '@obgyn/types';
import { Platform } from 'react-native';
import { type z } from 'zod';
import { API_URL } from '../config/env';
import { clearTokens, getOrCreateDeviceId, loadTokens, saveTokens } from './auth-storage';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Wording for auth errors the API reports as a bare code (same text as the web app). */
const AUTH_ERROR_MESSAGES: Record<string, string> = {
  [AUTH_ERROR_CODES.otpInvalid]: 'That code is wrong or has expired.',
  [AUTH_ERROR_CODES.invalidCredentials]: 'Wrong email, mobile number or password.',
  [AUTH_ERROR_CODES.noAccount]:
    'No account exists for that email or mobile number. Sign up first.',
  [AUTH_ERROR_CODES.accountExists]:
    'An account already uses this email or mobile number. Sign in instead.',
  [AUTH_ERROR_CODES.accountBlocked]: 'This account is blocked. Contact support.',
  [AUTH_ERROR_CODES.deviceLimit]:
    "You've reached your device limit. Remove a device from your account on another device first.",
  [AUTH_ERROR_CODES.deviceRevoked]: 'This device was removed from your account.',
  [AUTH_ERROR_CODES.wrongPassword]: 'Your current password is wrong.',
};

type SessionExpiredListener = (reason?: string) => void;
const listeners = new Set<SessionExpiredListener>();

export function subscribeSessionExpired(listener: SessionExpiredListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifySessionExpired(reason?: string): void {
  for (const listener of listeners) listener(reason);
}

let refreshInFlight: Promise<TokenPair | null> | null = null;

async function performRefresh(): Promise<TokenPair | null> {
  const [tokens, deviceId] = await Promise.all([loadTokens(), getOrCreateDeviceId()]);
  if (!tokens) return null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const res = await fetchWithTimeout(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: tokens.refreshToken, deviceId }),
    }, 15_000);

    if (res.ok) {
      const parsed = TokenPairSchema.parse(await res.json());
      await saveTokens({ accessToken: parsed.accessToken, refreshToken: parsed.refreshToken });
      return parsed;
    }

    const body = await safeJson(res);
    const code = extractCode(body);
    if (code === AUTH_ERROR_CODES.refreshRace && attempt === 0) {
      await new Promise((r) => setTimeout(r, 300));
      const latest = await loadTokens();
      if (latest && latest.refreshToken !== tokens.refreshToken) {
        return {
          accessToken: latest.accessToken,
          refreshToken: latest.refreshToken,
          accessTokenExpiresIn: 900,
          refreshTokenExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        };
      }
      continue;
    }

    await clearTokens();
    notifySessionExpired(extractMessage(body) ?? 'Your session expired. Please sign in again.');
    return null;
  }

  return null;
}

/** Single-flight token refresh shared across concurrent requests. */
export async function refreshTokensShared(): Promise<TokenPair | null> {
  if (!refreshInFlight) {
    refreshInFlight = performRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

export interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  schema?: z.ZodType<T, z.ZodTypeDef, unknown>;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export async function apiRequest<T = void>(path: string, options: RequestOptions<T> = {}): Promise<T> {
  const { method = 'GET', body, auth = true, schema, timeoutMs = 20_000, signal } = options;

  const exec = async (accessToken: string | null) => {
    // Which app this is (android / ios): the API lets learners watch live classes only in apps
    // that block screenshots and recording.
    const headers: Record<string, string> = { 'X-GIFS-Client': Platform.OS };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;

    return fetchWithTimeout(
      `${API_URL}${path}`,
      {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal,
      },
      timeoutMs,
    );
  };

  const tokens = auth ? await loadTokens() : null;
  let res = await exec(tokens?.accessToken ?? null);

  if (res.status === 401 && auth && tokens) {
    const refreshed = await refreshTokensShared();
    if (refreshed) {
      res = await exec(refreshed.accessToken);
    }
  }

  if (!res.ok) {
    const errBody = await safeJson(res);
    const code = extractCode(errBody);
    const msg =
      extractMessage(errBody) ??
      (code ? AUTH_ERROR_MESSAGES[code] : undefined) ??
      `Request failed (${res.status})`;
    if (
      auth &&
      (code === AUTH_ERROR_CODES.deviceRevoked || code === AUTH_ERROR_CODES.accountBlocked)
    ) {
      await clearTokens();
      notifySessionExpired(msg);
    }
    throw new ApiError(res.status, msg, code, errBody);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  if (!text) return undefined as T;
  const json: unknown = JSON.parse(text);
  return schema ? schema.parse(json) : (json as T);
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;
  const onAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onAbort, { once: true });

  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (externalSignal?.aborted) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError(408, 'Request timed out. Check your connection and try again.');
    }
    throw new ApiError(0, 'Unable to reach the server. Check API_URL and network.');
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onAbort);
  }
}

async function safeJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function extractCode(body: unknown): string | undefined {
  if (body && typeof body === 'object' && 'code' in body && typeof body.code === 'string') {
    return body.code;
  }
  return undefined;
}

function extractMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  if ('message' in body) {
    if (typeof body.message === 'string') return body.message;
    if (Array.isArray(body.message) && typeof body.message[0] === 'string') return body.message[0];
  }
  return undefined;
}
