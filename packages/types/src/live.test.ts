import { describe, expect, it } from 'vitest';
import { attendancePercent, attendanceWindow, attendedSeconds, LiveClassInputSchema, LiveJoinSchema, registrationBlock, seatsLeft, LiveRegistrationFieldsSchema, ZoomHostsReportSchema } from './live.js';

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

describe('registrationBlock (LMS-13)', () => {
  const now = new Date('2026-12-10T09:00:00Z');
  const base = {
    registrationMode: 'ENROLLED' as const,
    status: 'SCHEDULED' as const,
    startsAt: new Date('2026-12-10T10:00:00Z'),
    durationMin: 60,
    registrationCapacity: null,
    registrationClosesAt: null,
  };
  const ctx = { enrolled: true, registered: false, registeredCount: 0, now };

  it('is open for an enrolled learner before the deadline', () => {
    expect(registrationBlock(base, ctx)).toBeNull();
  });

  it('is not needed when registration is off', () => {
    expect(registrationBlock({ ...base, registrationMode: 'OFF' }, ctx)).toBe('NOT_REQUIRED');
  });

  it('needs enrolment only for ENROLLED classes', () => {
    expect(registrationBlock(base, { ...ctx, enrolled: false })).toBe('NOT_ENROLLED');
    expect(registrationBlock({ ...base, registrationMode: 'OPEN' }, { ...ctx, enrolled: false })).toBeNull();
  });

  it('closes at the deadline, or when the class ends if there is none', () => {
    expect(registrationBlock({ ...base, registrationClosesAt: new Date('2026-12-10T08:59:00Z') }, ctx)).toBe('REGISTRATION_CLOSED');
    expect(registrationBlock(base, { ...ctx, now: new Date('2026-12-10T10:30:00Z') })).toBeNull(); // late joiners while live
    expect(registrationBlock(base, { ...ctx, now: new Date('2026-12-10T11:00:00Z') })).toBe('REGISTRATION_CLOSED');
  });

  it('is closed for ended and cancelled classes', () => {
    expect(registrationBlock({ ...base, status: 'ENDED' }, ctx)).toBe('CLASS_CLOSED');
    expect(registrationBlock({ ...base, status: 'CANCELLED' }, ctx)).toBe('CLASS_CLOSED');
  });

  it('is full at capacity, but registrants may still edit their answers', () => {
    const full = { ...base, registrationCapacity: 2 };
    expect(registrationBlock(full, { ...ctx, registeredCount: 2 })).toBe('FULL');
    expect(registrationBlock(full, { ...ctx, registeredCount: 2, registered: true })).toBeNull();
    expect(registrationBlock(full, { ...ctx, registeredCount: 1 })).toBeNull();
  });

  it('counts seats left', () => {
    expect(seatsLeft(null, 5)).toBeNull();
    expect(seatsLeft(10, 3)).toBe(7);
    expect(seatsLeft(2, 5)).toBe(0);
  });
});

describe('LiveRegistrationFieldsSchema', () => {
  it('accepts valid fields and rejects bad ones', () => {
    const ok = LiveRegistrationFieldsSchema.safeParse([
      { key: 'hospital', label: 'Hospital', type: 'TEXT', required: true },
      { key: 'level', label: 'Training level', type: 'SELECT', options: ['Resident', 'Consultant'] },
    ]);
    expect(ok.success).toBe(true);
    expect(LiveRegistrationFieldsSchema.safeParse([{ key: 'x', label: 'Hi', type: 'TEXT' }]).success).toBe(false); // key too short
    expect(LiveRegistrationFieldsSchema.safeParse([{ key: 'level', label: 'Level', type: 'SELECT', options: ['Only one'] }]).success).toBe(false);
    expect(
      LiveRegistrationFieldsSchema.safeParse([
        { key: 'dup', label: 'One', type: 'TEXT' },
        { key: 'dup', label: 'Two', type: 'TEXT' },
      ]).success,
    ).toBe(false);
    expect(LiveRegistrationFieldsSchema.safeParse(Array.from({ length: 11 }, (_, i) => ({ key: `f${i}x`, label: 'Field', type: 'TEXT' }))).success).toBe(false);
  });
});

describe('Meetings and webinars', () => {
  it('schedules meetings by default and accepts webinars', () => {
    const base = { title: 'CTG rounds', startsAt: '2026-12-20T10:00:00+05:30', durationMin: 60 };
    expect(LiveClassInputSchema.parse(base).format).toBeUndefined();
    expect(LiveClassInputSchema.parse({ ...base, format: 'WEBINAR' }).format).toBe('WEBINAR');
    expect(LiveClassInputSchema.safeParse({ ...base, format: 'SEMINAR' }).success).toBe(false);
  });

  it('reads older join payloads and class summaries as meetings', () => {
    expect(LiveJoinSchema.parse({ mode: 'MOCK', userName: 'Asha', host: false })).toEqual({ mode: 'MOCK', format: 'MEETING', userName: 'Asha', host: false });
    const zoom = LiveJoinSchema.parse({
      mode: 'ZOOM', format: 'WEBINAR', sdkKey: 'k', signature: 's', meetingNumber: '1', password: '', userName: 'Asha',
      userEmail: 'learner-1@example.in', zak: null, customerKey: 'u', sdkVersion: '6.10.5',
    });
    expect(zoom.format).toBe('WEBINAR');
  });

  it('reports Zoom hosts without secrets', () => {
    const report = ZoomHostsReportSchema.parse({
      provider: 'ZOOM', coordination: 'redis', bufferMin: 10,
      hosts: [{ key: 'host1', label: 'Webinars', user: 'we***@example.org', formats: ['MEETING', 'WEBINAR'], meetingCapacity: null, webinarCapacity: 500, ready: true, accountRef: 'Ab12', upcomingBookings: 2, check: null }],
    });
    expect(Object.keys(report.hosts[0]!)).not.toContain('clientSecret');
  });
});
