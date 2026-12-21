import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type Redis from 'ioredis';

/** Nest injection token for the store below. */
export const ZOOM_COORDINATION = Symbol('ZOOM_COORDINATION');

/** Releases a lock; safe to call twice, and never releases someone else's lock. */
export type LockRelease = () => Promise<void>;

/**
 * Shared state for Zoom across API processes: each account's OAuth access token, and locks so
 * two processes never book the same host or fetch the same token at once.
 * Redis when REDIS_URL is set (and reachable); otherwise this process's memory, which is
 * correct for a single API process. Bookings are also protected by a Postgres advisory lock
 * (ZoomBookingService), so a Redis outage can't double-book a host.
 */
export interface ZoomCoordination {
  readonly kind: 'redis' | 'memory';
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlMs: number): Promise<void>;
  del(key: string): Promise<void>;
  /** Holds `key` for at most `ttlMs`; waits up to `waitMs` for it. null if still taken. */
  lock(key: string, ttlMs: number, waitMs: number): Promise<LockRelease | null>;
  close(): Promise<void>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const RETRY_MS = 100;

export class MemoryZoomCoordination implements ZoomCoordination {
  readonly kind = 'memory' as const;
  private readonly values = new Map<string, { value: string; expiresAt: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  async get(key: string): Promise<string | null> {
    const entry = this.values.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.values.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlMs: number): Promise<void> {
    this.values.set(key, { value, expiresAt: this.now() + ttlMs });
  }

  async del(key: string): Promise<void> {
    this.values.delete(key);
  }

  /** SET NX semantics: true if it was free (or expired) and is now ours. */
  setIfAbsent(key: string, value: string, ttlMs: number): boolean {
    const entry = this.values.get(key);
    if (entry && entry.expiresAt > this.now()) return false;
    this.values.set(key, { value, expiresAt: this.now() + ttlMs });
    return true;
  }

  deleteIfEquals(key: string, value: string): void {
    if (this.values.get(key)?.value === value) this.values.delete(key);
  }

  async lock(key: string, ttlMs: number, waitMs: number): Promise<LockRelease | null> {
    const token = randomUUID();
    const deadline = Date.now() + waitMs;
    for (;;) {
      if (this.setIfAbsent(key, token, ttlMs)) return async () => this.deleteIfEquals(key, token);
      if (Date.now() >= deadline) return null;
      await sleep(RETRY_MS);
    }
  }

  async close(): Promise<void> {
    this.values.clear();
  }
}

/** Deletes the lock only if it still holds our token (it may have expired and been retaken). */
const RELEASE_SCRIPT = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

/**
 * Redis, falling back to process memory while Redis is unreachable (a cache miss or a local
 * lock is better than a failed class booking). The connection is configured to fail fast.
 */
export class RedisZoomCoordination implements ZoomCoordination {
  private readonly logger = new Logger('ZoomCoordination');
  private readonly fallback = new MemoryZoomCoordination();
  private lastWarning = 0;

  constructor(private readonly redis: Redis) {}

  get kind(): 'redis' | 'memory' {
    return this.redis.status === 'ready' ? 'redis' : 'memory';
  }

  private async attempt<T>(viaRedis: () => Promise<T>, viaMemory: () => Promise<T>): Promise<T> {
    if (this.redis.status !== 'ready') return viaMemory();
    try {
      return await viaRedis();
    } catch (error) {
      const now = Date.now();
      if (now - this.lastWarning > 60_000) {
        this.lastWarning = now;
        this.logger.warn(`Redis unavailable for Zoom coordination, using this process only: ${String((error as Error)?.message ?? error)}`);
      }
      return viaMemory();
    }
  }

  get(key: string): Promise<string | null> {
    return this.attempt(
      () => this.redis.get(key),
      () => this.fallback.get(key),
    );
  }

  set(key: string, value: string, ttlMs: number): Promise<void> {
    return this.attempt(
      async () => {
        await this.redis.set(key, value, 'PX', Math.max(1, Math.round(ttlMs)));
      },
      () => this.fallback.set(key, value, ttlMs),
    );
  }

  del(key: string): Promise<void> {
    return this.attempt(
      async () => {
        await this.redis.del(key);
      },
      () => this.fallback.del(key),
    );
  }

  async lock(key: string, ttlMs: number, waitMs: number): Promise<LockRelease | null> {
    const token = randomUUID();
    const deadline = Date.now() + waitMs;
    for (;;) {
      const acquired = await this.attempt<'redis' | 'memory' | null>(
        async () => ((await this.redis.set(key, token, 'PX', ttlMs, 'NX')) === 'OK' ? 'redis' : null),
        async () => (this.fallback.setIfAbsent(key, token, ttlMs) ? 'memory' : null),
      );
      if (acquired === 'redis') {
        return async () => {
          await this.redis.eval(RELEASE_SCRIPT, 1, key, token).catch(() => undefined);
        };
      }
      if (acquired === 'memory') return async () => this.fallback.deleteIfEquals(key, token);
      if (Date.now() >= deadline) return null;
      await sleep(RETRY_MS);
    }
  }

  async close(): Promise<void> {
    await this.redis.quit().catch(() => undefined);
  }
}
