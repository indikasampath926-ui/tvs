import { describe, expect, it } from 'vitest';
import { calcItemsSubtotal, formatDateTime, formatLKR, isoDate, lineTotal } from '@/lib/format';

describe('formatLKR', () => {
  it('formats rupees with two decimals', () => {
    expect(formatLKR(1500)).toBe('Rs. 1,500.00');
    expect(formatLKR(12.5)).toBe('Rs. 12.50');
  });
  it('treats empty / invalid values as zero', () => {
    expect(formatLKR(null)).toBe('Rs. 0.00');
    expect(formatLKR(undefined)).toBe('Rs. 0.00');
    expect(formatLKR('abc')).toBe('Rs. 0.00');
  });
  it('accepts numeric strings (DECIMAL columns)', () => {
    expect(formatLKR('2500.00')).toBe('Rs. 2,500.00');
  });
});

describe('formatDateTime', () => {
  it('drops the seconds', () => expect(formatDateTime('2026-12-08 14:35:59')).toBe('2026-12-08 14:35'));
  it('shows a dash when empty', () => expect(formatDateTime(null)).toBe('-'));
});

describe('lineTotal / calcItemsSubtotal', () => {
  it('is qty × price − line discount', () => {
    expect(lineTotal({ qty: 2, unitPrice: 1000, discount: 150 })).toBe(1850);
  });
  it('never goes below zero', () => {
    expect(lineTotal({ qty: 1, unitPrice: 100, discount: 500 })).toBe(0);
  });
  it('handles string prices and missing discount', () => {
    expect(lineTotal({ qty: 3, unitPrice: '250.50' as unknown as number, discount: undefined as unknown as number })).toBeCloseTo(751.5);
  });
  it('adds up all lines', () => {
    expect(
      calcItemsSubtotal([
        { qty: 1, unitPrice: 2500, discount: 0 },
        { qty: 2, unitPrice: 1200, discount: 200 },
      ]),
    ).toBe(4700);
    expect(calcItemsSubtotal([])).toBe(0);
  });
});

describe('isoDate (Sri Lanka time)', () => {
  it('uses the Colombo date, not UTC', () => {
    // 2026-12-07 20:00 UTC is already 2026-12-08 01:30 in Sri Lanka.
    expect(isoDate(0, new Date('2026-12-07T20:00:00Z'))).toBe('2026-12-08');
  });
  it('offsets by days across month ends', () => {
    expect(isoDate(14, new Date('2026-12-25T06:00:00Z'))).toBe('2027-01-08');
    expect(isoDate(-1, new Date('2026-03-01T06:00:00Z'))).toBe('2026-02-28');
  });
});
