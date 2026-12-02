import { revalidatePath } from 'next/cache';
import type { ActionResult } from './types';

/** An error whose message is safe to show to the user. */
export class UserError extends Error {}

/** Wraps a mutation: returns a toast-friendly result and refreshes every page. */
export async function runAction(fn: () => Promise<string>): Promise<ActionResult> {
  try {
    const message = await fn();
    revalidatePath('/', 'layout');
    return { ok: true, message };
  } catch (err) {
    if (err instanceof UserError) return { ok: false, error: err.message };
    const code = (err as { code?: string }).code;
    if (code === 'ER_DUP_ENTRY') {
      return { ok: false, error: 'That record already exists (duplicate plate number, SKU or document number).' };
    }
    if (code === 'ECONNREFUSED' || code === 'ER_ACCESS_DENIED_ERROR' || code === 'ER_BAD_DB_ERROR') {
      return { ok: false, error: 'Cannot reach the MySQL database. Check your .env.local settings.' };
    }
    console.error(err);
    // Locally (next dev) show the real reason to speed up fixing; the live site keeps the generic message.
    const detail = process.env.NODE_ENV !== 'production' && err instanceof Error ? ` (${err.message})` : '';
    return { ok: false, error: `Something went wrong. Check the server logs for details.${detail}` };
  }
}

// ---------------------------------------------------------------- input validation

export function text(value: unknown, field: string, opts: { required?: boolean; max?: number } = {}): string {
  const s = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
  if (opts.required && !s) throw new UserError(`${field} is required.`);
  if (opts.max && s.length > opts.max) throw new UserError(`${field} must be at most ${opts.max} characters.`);
  return s;
}

export function num(value: unknown, field: string, opts: { min?: number; max?: number; int?: boolean } = {}): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) throw new UserError(`${field} must be a number.`);
  if (opts.int && !Number.isInteger(n)) throw new UserError(`${field} must be a whole number.`);
  if (opts.min !== undefined && n < opts.min) throw new UserError(`${field} must be at least ${opts.min}.`);
  if (opts.max !== undefined && n > opts.max) throw new UserError(`${field} must be at most ${opts.max}.`);
  return n;
}

export function id(value: unknown, field: string): number {
  return num(value, field, { min: 1, int: true });
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) throw new UserError(`Invalid ${field}.`);
  return value as T;
}

export function dateStr(value: unknown, field: string): string {
  const s = text(value, field, { required: true });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new UserError(`${field} must be a valid date.`);
  return s;
}

export function monthStr(value: unknown): string {
  const s = text(value, 'Month', { required: true });
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw new UserError('Invalid payroll month.');
  return s;
}
