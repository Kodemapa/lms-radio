import { describe, expect, it } from 'vitest';
import { attendancePercent, attendanceWindow, attendedSeconds, LiveClassInputSchema } from './live.js';

const at = (min: number) => new Date(Date.UTC(2026, 10, 30, 10, min));

describe('live attendance', () => {
  it('unions overlapping Zoom and heartbeat segments instead of adding them', () => {
    const segments = [
      { joinedAt: at(0), leftAt: at(30) }, // Zoom
      { joinedAt: at(1), leftAt: at(29) }, // heartbeats over the same time
      { joinedAt: at(40), leftAt: at(50) },
    ];
    expect(attendedSeconds(segments, at(0), at(60))).toBe(40 * 60);
  });

  it('clips to the class window and counts open segments up to its end', () => {
    expect(attendedSeconds([{ joinedAt: at(-10), leftAt: null }], at(0), at(45))).toBe(45 * 60);
    expect(attendedSeconds([{ joinedAt: at(50), leftAt: at(70) }], at(0), at(60))).toBe(10 * 60);
    expect(attendedSeconds([{ joinedAt: at(5), leftAt: at(10) }], at(20), at(10))).toBe(0);
  });

  it('joins touching segments without counting the seam twice', () => {
    const segments = [
      { joinedAt: at(0), leftAt: at(10) },
      { joinedAt: at(10), leftAt: at(20) },
    ];
    expect(attendedSeconds(segments, at(0), at(60))).toBe(20 * 60);
  });

  it('computes a capped percentage', () => {
    expect(attendancePercent(45 * 60, 60 * 60)).toBe(75);
    expect(attendancePercent(90 * 60, 60 * 60)).toBe(100);
    expect(attendancePercent(10, 0)).toBe(0);
  });

  it('measures a live class until now and an ended class until it ended', () => {
    const base = { startsAt: at(0), durationMin: 60, startedAt: at(5), endedAt: null };
    expect(attendanceWindow({ ...base, status: 'LIVE' }, at(20))).toEqual({ start: at(5), end: at(20) });
    expect(attendanceWindow({ ...base, status: 'ENDED', endedAt: at(50) }, at(90))).toEqual({ start: at(5), end: at(50) });
    expect(attendanceWindow({ ...base, startedAt: null, status: 'SCHEDULED' }, at(0))).toEqual({ start: at(0), end: at(60) });
  });

  it('validates the schedule form', () => {
    expect(LiveClassInputSchema.safeParse({ title: 'CTG review', startsAt: '2026-12-01T10:00:00+05:30', durationMin: 60 }).success).toBe(true);
    expect(LiveClassInputSchema.safeParse({ title: '', startsAt: 'tomorrow', durationMin: 5 }).success).toBe(false);
  });
});
