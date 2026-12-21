import { describe, expect, it } from 'vitest';
import { monthGrid, parse, toValue } from './date-time-field';

describe('date-time field helpers', () => {
  it('round-trips a local date-time value (same format as datetime-local)', () => {
    const value = '2026-12-18T22:05';
    const d = parse(value)!;
    expect(d.getHours()).toBe(22);
    expect(d.getMinutes()).toBe(5);
    expect(toValue(d)).toBe(value);
  });

  it('treats empty or invalid input as "not set"', () => {
    expect(parse('')).toBeNull();
    expect(parse('not a date')).toBeNull();
  });

  it('lays out six whole weeks, Sunday first, covering the month', () => {
    const days = monthGrid(new Date(2026, 11, 1)); // December 2026 starts on a Tuesday
    expect(days).toHaveLength(42);
    expect(days.every((d, i) => d.getDay() === i % 7)).toBe(true);
    expect(toValue(days[0]!).slice(0, 10)).toBe('2026-11-29');
    expect(days.filter((d) => d.getMonth() === 11)).toHaveLength(31);
  });
});
