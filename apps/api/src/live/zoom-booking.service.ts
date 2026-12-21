import { ConflictException, Inject, Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import { type LiveFormat } from '@obgyn/types';
import { type Prisma } from '@prisma/client';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { MemoryZoomCoordination, ZOOM_COORDINATION, type ZoomCoordination } from './zoom-coordination';
import { suitableHosts, type ZoomHostConfig } from './zoom-hosts';

/** A host's booking lock is held at most this long (covers reading its Zoom calendar, the create call and the save). */
const LOCK_TTL_MS = 90_000;
/** How long to wait for a host another request is booking before trying the next one. */
const LOCK_WAIT_MS = 3_000;

export interface SlotRequest {
  format: LiveFormat;
  startsAt: Date;
  durationMin: number;
  /** Expected attendance (e.g. the seat limit); hosts whose licence is smaller are skipped. */
  expected: number | null;
  provider: 'ZOOM' | 'MOCK';
  /** The class being rescheduled: its own booking doesn't count as a clash. */
  liveClassId?: string;
  /** Hosts not to use (e.g. the one being moved away from). */
  excludeHostKeys?: string[];
  /** A host was already skipped because its Zoom calendar couldn't be read (rescheduling). */
  unverified?: boolean;
  /** A host was already skipped for a recurring meeting/webinar with no fixed time (rescheduling). */
  floating?: boolean;
}

/**
 * Read-only check of the host's own Zoom calendar (meetings scheduled outside the LMS):
 * `free`, `busy`, or `unknown` when it couldn't be read. Real Zoom only; the mock has none.
 */
export type CalendarCheck = (host: ZoomHostConfig, slot: { startsAt: Date; endsAt: Date }) => Promise<CalendarAnswer>;
/**
 * `unknown`: the calendar couldn't be read (may pass). `floating`: it was read, but holds a
 * recurring meeting or webinar with no fixed time, so the host is never verifiably free.
 */
export type CalendarAnswer = 'free' | 'busy' | 'unknown' | 'floating';

/** Thrown inside a booking transaction when the advisory-locked recheck finds a clash. */
export class SlotTaken extends Error {}

type Tx = Prisma.TransactionClient;

/**
 * Assigns Zoom hosts to live classes. A Zoom user can host one meeting or webinar at a time,
 * so a host's active bookings never overlap (scheduled time plus ZOOM_BOOKING_BUFFER_MIN).
 *
 * Booking a host:
 *  1. suitable hosts (licensed for the format, big enough), best first;
 *  2. per host: take its Redis lock, check for a clash, create the Zoom meeting/webinar;
 *  3. save in one transaction that first takes a Postgres advisory lock on the host and checks
 *     again (correct even when Redis is down or a lock expired); on a clash the new Zoom
 *     meeting is deleted and the next host is tried.
 */
@Injectable()
export class ZoomBookingService {
  private readonly logger = new Logger(ZoomBookingService.name);
  private readonly store: ZoomCoordination;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    @Optional() @Inject(ZOOM_COORDINATION) coordination?: ZoomCoordination,
  ) {
    this.store = coordination ?? new MemoryZoomCoordination();
  }

  bufferMs(): number {
    return (this.config.get('ZOOM_BOOKING_BUFFER_MIN') ?? 10) * 60_000;
  }

  /** The booked window of a class: scheduled time plus the changeover buffer. */
  window(startsAt: Date, durationMin: number): { startsAt: Date; endsAt: Date } {
    return { startsAt, endsAt: new Date(startsAt.getTime() + durationMin * 60_000 + this.bufferMs()) };
  }

  private clashWhere(hostKey: string, slot: { startsAt: Date; endsAt: Date }, liveClassId?: string): Prisma.ZoomHostBookingWhereInput {
    return {
      hostKey,
      releasedAt: null,
      startsAt: { lt: slot.endsAt },
      endsAt: { gt: slot.startsAt },
      ...(liveClassId ? { liveClassId: { not: liveClassId } } : {}),
    };
  }

  /** Free at that time (no other active booking overlaps). */
  async isFree(hostKey: string, slot: { startsAt: Date; endsAt: Date }, liveClassId?: string, db: Tx | PrismaService = this.prisma): Promise<boolean> {
    return (await db.zoomHostBooking.count({ where: this.clashWhere(hostKey, slot, liveClassId) })) === 0;
  }

  /** Serialises every booking of one host across API processes until the transaction ends. */
  private async advisoryLock(tx: Tx, hostKey: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`zoom-host:${hostKey}`}))`;
  }

  /** Runs `fn` holding the host's Redis lock, or returns `busy` if another request keeps it. */
  async withHostLock<T>(hostKey: string, fn: () => Promise<T>): Promise<T | 'busy'> {
    const release = await this.store.lock(`zoom:host:${hostKey}`, LOCK_TTL_MS, LOCK_WAIT_MS);
    if (!release) return 'busy';
    try {
      return await fn();
    } finally {
      await release();
    }
  }

  /**
   * Inside a booking transaction: lock the host and recheck that the slot is still free.
   * Throws (and so rolls back) if it isn't; `book` then tries the next host.
   */
  async confirmFree(tx: Tx, hostKey: string, slot: { startsAt: Date; endsAt: Date }, liveClassId?: string): Promise<void> {
    await this.advisoryLock(tx, hostKey);
    if (!(await this.isFree(hostKey, slot, liveClassId, tx))) throw new SlotTaken();
  }

  /**
   * Books the first suitable free host. A host is free when no LMS booking overlaps and, for
   * real Zoom, `checkCalendar` finds nothing of the host's own in Zoom at that time. `create`
   * makes the Zoom meeting on that host (nothing for the mock), `save` writes the class and its
   * booking inside the locked transaction, `undo` deletes the meeting if saving fails.
   *
   * If a host's Zoom calendar can't be read, that host is not booked. If no host could be
   * booked and any was skipped for that reason, the answer is ZOOM_AVAILABILITY_UNVERIFIED
   * (never a booking on a host whose availability is unknown).
   */
  async book<M, R>(
    request: SlotRequest,
    hosts: ZoomHostConfig[],
    steps: {
      create: (host: ZoomHostConfig) => Promise<M>;
      save: (tx: Tx, host: ZoomHostConfig, meeting: M, slot: { startsAt: Date; endsAt: Date }) => Promise<R>;
      undo: (host: ZoomHostConfig, meeting: M) => Promise<void>;
      checkCalendar?: CalendarCheck;
    },
  ): Promise<{ host: ZoomHostConfig; result: R }> {
    const candidates = suitableHosts(hosts, request.format, request.expected).filter((h) => !request.excludeHostKeys?.includes(h.key));
    if (candidates.length === 0) {
      throw new ConflictException({ code: 'ZOOM_NO_SUITABLE_HOST', format: request.format });
    }
    const slot = this.window(request.startsAt, request.durationMin);
    let unverified = request.unverified ?? false;
    let floating = request.floating ?? false;
    for (const host of candidates) {
      const outcome = await this.withHostLock(host.key, async () => {
        if (!(await this.isFree(host.key, slot, request.liveClassId))) return null;
        if (steps.checkCalendar) {
          const calendar = await steps.checkCalendar(host, slot);
          if (calendar === 'unknown') unverified = true;
          if (calendar === 'floating') floating = true;
          if (calendar !== 'free') return null;
        }
        const meeting = await steps.create(host);
        try {
          return await this.prisma.$transaction(async (tx) => {
            await this.confirmFree(tx, host.key, slot, request.liveClassId);
            return steps.save(tx, host, meeting, slot);
          });
        } catch (error) {
          await steps.undo(host, meeting).catch((undoError: unknown) => this.logger.warn(`Could not delete an unused Zoom meeting on ${host.key}: ${String(undoError)}`));
          if (error instanceof SlotTaken) return null;
          throw error;
        }
      });
      if (outcome !== null && outcome !== 'busy') return { host, result: outcome };
    }
    if (unverified) throw new ServiceUnavailableException({ code: 'ZOOM_AVAILABILITY_UNVERIFIED', format: request.format });
    // Every other host was busy or unsuitable; one or more hold a meeting/webinar with no fixed
    // time. Not a temporary fault: the admin must move that meeting or use another Zoom user.
    if (floating) throw new ConflictException({ code: 'ZOOM_HOST_RECURRING_NO_TIME', format: request.format });
    throw new ConflictException({ code: 'ZOOM_NO_HOST_FREE', format: request.format });
  }

  /** The class no longer needs its host from `at` on (cancelled or ended). */
  async release(liveClassId: string, at: Date, db: Tx | PrismaService = this.prisma): Promise<void> {
    await db.zoomHostBooking.updateMany({ where: { liveClassId, releasedAt: null }, data: { releasedAt: at } });
  }

  /** Upcoming active bookings per host (staff diagnostics). */
  async upcoming(now = new Date()): Promise<Map<string, number>> {
    const rows = await this.prisma.zoomHostBooking.groupBy({
      by: ['hostKey'],
      where: { releasedAt: null, endsAt: { gt: now } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.hostKey, r._count._all]));
  }

  /** A host's configuration went missing for an existing booking: tell the admin precisely. */
  static missingHost(hostKey: string): ServiceUnavailableException {
    return new ServiceUnavailableException({ code: 'ZOOM_HOST_MISSING', hostKey });
  }
}
