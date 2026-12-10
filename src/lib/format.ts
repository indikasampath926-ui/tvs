import type { LineItem } from './types';

export function formatLKR(amount: number | string | null | undefined): string {
  const num = Number(amount) || 0;
  return 'Rs. ' + num.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** 'YYYY-MM-DD HH:MM:SS' -> 'YYYY-MM-DD HH:MM' */
export function formatDateTime(value: string | null | undefined): string {
  return value ? value.slice(0, 16) : '-';
}

type Priced = Pick<LineItem, 'qty' | 'unitPrice' | 'discount'>;

/** qty × unit price − line discount (never below 0). */
export function lineTotal(i: Priced): number {
  return Math.max(0, Number(i.qty) * Number(i.unitPrice) - (Number(i.discount) || 0));
}

export function calcItemsSubtotal(items: Priced[]): number {
  return items.reduce((sum, i) => sum + lineTotal(i), 0);
}

/** The garage's time zone — used for "today" so a UTC cloud server still uses Sri Lankan dates. */
export const APP_TIME_ZONE = 'Asia/Colombo';

const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: APP_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Today's date in Sri Lanka as YYYY-MM-DD, optionally offset by N days. */
export function isoDate(offsetDays = 0, from = new Date()): string {
  const [y, m, d] = ymd.format(from).split('-').map(Number); // en-CA formats as YYYY-MM-DD
  const shifted = new Date(Date.UTC(y, m - 1, d + offsetDays));
  return shifted.toISOString().slice(0, 10);
}

export function currentMonth(): string {
  return isoDate().slice(0, 7);
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

/** The warranty to show for a part, or null when it has none (blank or "No warranty"). */
export function warrantyOf(w: string | null | undefined): string | null {
  const t = w?.trim();
  return t && !/^no\b/i.test(t) ? t : null;
}
