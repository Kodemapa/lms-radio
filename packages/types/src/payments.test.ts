import { describe, expect, it } from 'vitest';
import { formatRupees, receiptNumberFor } from './payments.js';

describe('payments helpers', () => {
  it('makes a readable receipt number from the payment id and date', () => {
    expect(
      receiptNumberFor('3f9a1c2b-0000-4000-8000-000000000001', new Date('2026-12-02T10:00:00Z')),
    ).toBe('GIFS-20261202-3F9A1C2B');
  });

  it('formats rupees in the Indian style', () => {
    expect(formatRupees(4999900)).toBe('₹49,999');
    expect(formatRupees(12345)).toBe('₹123.45');
  });
});
