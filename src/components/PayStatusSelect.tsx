'use client';

import { PAY_STATUSES, type PayStatus } from '@/lib/types';

export const PAY_STATUS_CLS: Record<PayStatus, string> = {
  Pending: 'border-rose-200 bg-rose-50 text-rose-700',
  'In Progress': 'border-amber-200 bg-amber-50 text-amber-800',
  Done: 'border-emerald-200 bg-emerald-50 text-emerald-700',
};

/** Coloured Pending / In Progress / Done dropdown for payments the workshop has to make. */
export function PayStatusSelect({ value, onChange, disabled }: { value: PayStatus; onChange: (s: PayStatus) => void; disabled?: boolean }) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as PayStatus)}
      className={`rounded-lg border px-2 py-1 text-xs font-semibold focus:outline-none disabled:opacity-70 ${PAY_STATUS_CLS[value]}`}
    >
      {PAY_STATUSES.map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
    </select>
  );
}
