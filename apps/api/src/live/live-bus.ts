import { Injectable } from '@nestjs/common';

/**
 * Wakes classroom long-polls when something changes (a question, an answer, a quiz, the
 * class starting or ending). In memory: with several API processes a change made in
 * another process is still picked up, because each waiting poll also re-reads the class's
 * `version` every few seconds (LiveService.state). Redis pub/sub can replace this later.
 */
@Injectable()
export class LiveBus {
  private readonly waiters = new Map<string, Set<() => void>>();

  notify(liveClassId: string): void {
    const set = this.waiters.get(liveClassId);
    if (!set) return;
    this.waiters.delete(liveClassId);
    for (const wake of set) wake();
  }

  /** Resolves on the next change to the class, or after `ms`, whichever comes first. */
  wait(liveClassId: string, ms: number): Promise<void> {
    return new Promise((resolve) => {
      const set = this.waiters.get(liveClassId) ?? new Set<() => void>();
      const done = () => {
        clearTimeout(timer);
        set.delete(done);
        if (set.size === 0 && this.waiters.get(liveClassId) === set) this.waiters.delete(liveClassId);
        resolve();
      };
      const timer = setTimeout(done, ms);
      set.add(done);
      this.waiters.set(liveClassId, set);
    });
  }

  /** For tests and health: how many polls are waiting. */
  waiting(liveClassId: string): number {
    return this.waiters.get(liveClassId)?.size ?? 0;
  }
}
