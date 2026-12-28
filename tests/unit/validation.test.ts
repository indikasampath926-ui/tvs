import { describe, expect, it, vi } from 'vitest';

// runAction refreshes Next.js pages after a save; not needed here.
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { UserError, dateStr, id, monthStr, num, oneOf, runAction, text } from '@/lib/action-utils';
import { allowanceDefault, calcNetSalary } from '@/lib/payroll';
import { parseCsv, toCsv } from '@/lib/csv';

describe('text', () => {
  it('trims and enforces required / max', () => {
    expect(text('  hi  ', 'Name')).toBe('hi');
    expect(text(null, 'Name')).toBe('');
    expect(() => text(' ', 'Name', { required: true })).toThrow('Name is required.');
    expect(() => text('abcdef', 'Code', { max: 3 })).toThrow('Code must be at most 3 characters.');
  });
});

describe('num / id', () => {
  it('parses numbers and checks limits', () => {
    expect(num('12.5', 'Price')).toBe(12.5);
    expect(() => num('x', 'Price')).toThrow('Price must be a number.');
    expect(() => num(1.5, 'Qty', { int: true })).toThrow('Qty must be a whole number.');
    expect(() => num(-1, 'Qty', { min: 0 })).toThrow('Qty must be at least 0.');
    expect(() => num(10, 'Qty', { max: 5 })).toThrow('Qty must be at most 5.');
  });
  it('ids are positive whole numbers', () => {
    expect(id('7', 'Job')).toBe(7);
    expect(() => id(0, 'Job')).toThrow(UserError);
    expect(() => id(2.5, 'Job')).toThrow(UserError);
  });
});

describe('oneOf / dateStr / monthStr', () => {
  it('only allows listed values', () => {
    expect(oneOf('Cash', ['Cash', 'Card'] as const, 'method')).toBe('Cash');
    expect(() => oneOf('Bitcoin', ['Cash', 'Card'] as const, 'method')).toThrow('Invalid method.');
  });
  it('checks date formats', () => {
    expect(dateStr('2026-12-08', 'Date')).toBe('2026-12-08');
    expect(() => dateStr('08/12/2026', 'Date')).toThrow('Date must be a valid date.');
    expect(monthStr('2026-12')).toBe('2026-12');
    expect(() => monthStr('2026-13')).toThrow('Invalid payroll month.');
  });
});

describe('runAction', () => {
  it('returns ok with the message', async () => {
    await expect(runAction(async () => 'Saved')).resolves.toEqual({ ok: true, message: 'Saved' });
  });
  it('turns a UserError into a friendly error', async () => {
    await expect(
      runAction(async () => {
        throw new UserError('Plate is required.');
      }),
    ).resolves.toEqual({ ok: false, error: 'Plate is required.' });
  });
  it('explains duplicate records', async () => {
    const res = await runAction(async () => {
      throw Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' });
    });
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining('already exists') });
  });
  it('hides unexpected errors behind a generic message', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await runAction(async () => {
      throw new Error('boom');
    });
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining('Something went wrong') });
    spy.mockRestore();
  });
});

describe('calcNetSalary', () => {
  it('base + overtime + commission + labour − advances', () => {
    expect(calcNetSalary({ baseSalary: 50000, overtimeHours: 10, overtimeRate: 300, commissionBonus: 2000, laborEarnings: 8000, advances: 5000 })).toEqual({
      otPay: 3000,
      allowances: 0,
      gross: 63000,
      net: 58000,
    });
  });
  it('adds the allowances; a % allowance is a share of the basic salary', () => {
    expect(allowanceDefault('pct', 10, 50000)).toBe(5000);
    expect(allowanceDefault('amount', 3000, 50000)).toBe(3000);
    // Per working day: rate × days worked (Half Day = ½); no days worked → nothing.
    expect(allowanceDefault('daily', 300, 50000, 21.5)).toBe(6450);
    expect(allowanceDefault('daily', 300, 50000, 0)).toBe(0);
    expect(allowanceDefault('daily', 300, 50000)).toBe(0);
    // Manual / Discretionary: nothing accrues — the amount is typed when paid.
    expect(allowanceDefault('manual', 300, 50000, 20)).toBe(0);
    expect(calcNetSalary({ baseSalary: 50000, overtimeHours: 0, overtimeRate: 0, commissionBonus: 0, allowanceTotal: 8000, advances: 5000 })).toEqual({
      otPay: 0,
      allowances: 8000,
      gross: 58000,
      net: 53000,
    });
  });
  it('never pays a negative salary', () => {
    expect(calcNetSalary({ baseSalary: 1000, overtimeHours: 0, overtimeRate: 0, commissionBonus: 0, advances: 5000 }).net).toBe(0);
  });
});

describe('CSV', () => {
  it('parses quotes, commas, newlines and BOM', () => {
    const rows = parseCsv('﻿sku,name,price\r\nP1,"Oil, 1L",1200\nP2,"Say ""hi""",50\n\n');
    expect(rows).toEqual([
      ['sku', 'name', 'price'],
      ['P1', 'Oil, 1L', '1200'],
      ['P2', 'Say "hi"', '50'],
    ]);
  });
  it('detects ; as the delimiter (Excel in some locales)', () => {
    expect(parseCsv('a;b\n1;2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
  it('round-trips through toCsv', () => {
    const data = [
      ['Name', 'Note'],
      ['Kasun', 'said "ok", then left'],
    ];
    expect(parseCsv(toCsv(data))).toEqual(data);
  });
});
