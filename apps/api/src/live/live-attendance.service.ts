import { Injectable } from '@nestjs/common';
import { attendancePercent, attendanceWindow, attendedSeconds, LIVE_ATTENDANCE } from '@obgyn/types';
import { type LiveClass } from '@prisma/client';
import { ACTIVE_ENROLLMENT } from '../common/enrollment';
import { PrismaService } from '../prisma/prisma.service';

type ClassTiming = Pick<LiveClass, 'id' | 'startsAt' | 'durationMin' | 'startedAt' | 'endedAt' | 'status' | 'lessonId' | 'courseId' | 'completionPercent'>;

const GAP_MS = LIVE_ATTENDANCE.heartbeatGapSec * 1000;

/**
 * Attendance from two independent sources, so one failing doesn't lose it:
 * - Zoom webhooks (participant joined / left; customer_key = our user id);
 * - the classroom tab's heartbeat while the learner is in the meeting.
 * Time is the union of both (never double counted), inside the class window. Only the
 * classroom tab sends heartbeats, so a quiz opened in another tab changes nothing here.
 */
@Injectable()
export class LiveAttendanceService {
  constructor(private readonly prisma: PrismaService) {}

  async heartbeat(cls: ClassTiming, userId: string, now = new Date()): Promise<void> {
    const last = await this.prisma.liveAttendanceSegment.findFirst({
      where: { liveClassId: cls.id, userId, source: 'HEARTBEAT' },
      orderBy: { joinedAt: 'desc' },
    });
    if (last?.leftAt && now.getTime() - last.leftAt.getTime() <= GAP_MS) {
      await this.prisma.liveAttendanceSegment.update({ where: { id: last.id }, data: { leftAt: now } });
    } else {
      await this.prisma.liveAttendanceSegment.create({
        data: { liveClassId: cls.id, userId, source: 'HEARTBEAT', joinedAt: now, leftAt: now },
      });
    }
    await this.recompute(cls, userId, now);
  }

  /** The classroom tab closed or the learner left the meeting. */
  async leave(cls: ClassTiming, userId: string, now = new Date()): Promise<void> {
    const last = await this.prisma.liveAttendanceSegment.findFirst({
      where: { liveClassId: cls.id, userId, source: 'HEARTBEAT' },
      orderBy: { joinedAt: 'desc' },
    });
    if (last?.leftAt && now.getTime() - last.leftAt.getTime() <= GAP_MS) {
      await this.prisma.liveAttendanceSegment.update({ where: { id: last.id }, data: { leftAt: now } });
    }
    // A Zoom leave webhook will follow for real meetings; until then the open Zoom segment
    // still counts, which matches what Zoom reports.
    await this.recompute(cls, userId, now, { left: true });
  }

  async zoomJoined(cls: ClassTiming, userId: string, at: Date, participantId: string | null): Promise<void> {
    if (participantId) {
      const open = await this.prisma.liveAttendanceSegment.count({
        where: { liveClassId: cls.id, userId, source: 'ZOOM', participantId, leftAt: null },
      });
      if (open > 0) return; // duplicate delivery
    }
    await this.prisma.liveAttendanceSegment.create({
      data: { liveClassId: cls.id, userId, source: 'ZOOM', joinedAt: at, leftAt: null, participantId },
    });
    await this.recompute(cls, userId, at);
  }

  async zoomLeft(cls: ClassTiming, userId: string, at: Date, participantId: string | null): Promise<void> {
    const open =
      (participantId
        ? await this.prisma.liveAttendanceSegment.findFirst({
            where: { liveClassId: cls.id, userId, source: 'ZOOM', participantId, leftAt: null },
            orderBy: { joinedAt: 'desc' },
          })
        : null) ??
      (await this.prisma.liveAttendanceSegment.findFirst({
        where: { liveClassId: cls.id, userId, source: 'ZOOM', leftAt: null },
        orderBy: { joinedAt: 'desc' },
      }));
    if (!open) return;
    await this.prisma.liveAttendanceSegment.update({ where: { id: open.id }, data: { leftAt: at < open.joinedAt ? open.joinedAt : at } });
    await this.recompute(cls, userId, at, { left: true });
  }

  /** Learners whose page reported recently (staff dashboard: "present now"). */
  presentCount(liveClassId: string, now = new Date()): Promise<number> {
    return this.prisma.liveAttendance.count({
      where: { liveClassId, lastLeaveAt: null, lastSeenAt: { gte: new Date(now.getTime() - GAP_MS) } },
    });
  }

  /**
   * The class ended: close every open segment at the end time, recompute everyone, and
   * complete the linked lesson for learners who attended enough of it.
   */
  async finalize(cls: ClassTiming): Promise<void> {
    const end = cls.endedAt ?? new Date();
    await this.prisma.liveAttendanceSegment.updateMany({ where: { liveClassId: cls.id, leftAt: null }, data: { leftAt: end } });
    const users = await this.prisma.liveAttendanceSegment.findMany({
      where: { liveClassId: cls.id },
      distinct: ['userId'],
      select: { userId: true },
    });
    for (const { userId } of users) await this.recompute(cls, userId, end, { left: true });
    if (!cls.lessonId) return;
    const qualified = await this.prisma.liveAttendance.findMany({
      where: { liveClassId: cls.id, percent: { gte: cls.completionPercent } },
      select: { userId: true },
    });
    const enrolled = new Set(
      (
        await this.prisma.enrollment.findMany({
          where: { courseId: cls.courseId, userId: { in: qualified.map((q) => q.userId) }, ...ACTIVE_ENROLLMENT },
          select: { userId: true },
        })
      ).map((e) => e.userId),
    );
    const now = new Date();
    for (const { userId } of qualified) {
      if (!enrolled.has(userId)) continue;
      await this.prisma.lessonProgress.upsert({
        where: { userId_lessonId: { userId, lessonId: cls.lessonId } },
        create: { userId, lessonId: cls.lessonId, courseId: cls.courseId, completedAt: now },
        // Don't overwrite an earlier completion date.
        update: {},
      });
      await this.prisma.lessonProgress.updateMany({
        where: { userId, lessonId: cls.lessonId, completedAt: null },
        data: { completedAt: now, skipped: false },
      });
    }
  }

  async recompute(cls: ClassTiming, userId: string, now = new Date(), { left = false }: { left?: boolean } = {}): Promise<void> {
    const segments = await this.prisma.liveAttendanceSegment.findMany({
      where: { liveClassId: cls.id, userId },
      select: { joinedAt: true, leftAt: true, source: true },
    });
    if (segments.length === 0) return;
    const { start, end } = attendanceWindow(cls, now);
    const durationSec = attendedSeconds(segments, start, end);
    const percent = attendancePercent(durationSec, Math.round((end.getTime() - start.getTime()) / 1000));
    const firstJoinAt = new Date(Math.min(...segments.map((s) => s.joinedAt.getTime())));
    const zoomOpen = segments.some((s) => s.source === 'ZOOM' && !s.leftAt);
    const lastSeen = new Date(Math.max(...segments.map((s) => (s.leftAt ?? now).getTime())));
    const present = zoomOpen || (!left && now.getTime() - lastSeen.getTime() <= GAP_MS);
    const data = { firstJoinAt, lastSeenAt: lastSeen, lastLeaveAt: present ? null : lastSeen, durationSec, percent };
    await this.prisma.liveAttendance.upsert({
      where: { liveClassId_userId: { liveClassId: cls.id, userId } },
      create: { liveClassId: cls.id, userId, ...data },
      update: data,
    });
  }
}
