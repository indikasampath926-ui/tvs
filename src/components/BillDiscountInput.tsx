'use client';

import { useEffect, useState } from 'react';
import { formatLKR } from '@/lib/format';
import { inputCls } from './ui';

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Bill discount typed in rupees, or — with the "%" box ticked — as a percentage of the subtotal.
 * `discount` / `onChange` are always in LKR (that is what is saved); a % discount follows the subtotal as items change.
 */
export function BillDiscountInput({
  subtotal,
  discount,
  onChange,
  inputClassName = '',
  labelClassName,
}: {
  subtotal: number;
  discount: number;
  onChange: (lkr: number) => void;
  inputClassName?: string;
  labelClassName: string;
}) {
  const [pctMode, setPctMode] = useState(false);
  const [pct, setPct] = useState('');

  // Keep a % discount in step with the subtotal.
  useEffect(() => {
    if (pctMode) onChange(round2((subtotal * (Number(pct) || 0)) / 100));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal, pctMode, pct]);

  return (
    <div>
      <label className={labelClassName}>Bill Discount ({pctMode ? '%' : 'LKR'})</label>
      <div className="flex items-center gap-2">
        <label
          className="flex shrink-0 cursor-pointer items-center gap-1 text-xs font-semibold text-slate-600"
          title="Tick to enter the discount as a percentage"
        >
          <input
            type="checkbox"
            checked={pctMode}
            onChange={(e) => {
              const on = e.target.checked;
              setPctMode(on);
              // Carry the current discount over to the other unit.
              if (on) setPct(subtotal > 0 && discount > 0 ? String(round2((discount / subtotal) * 100)) : '');
            }}
            className="h-4 w-4 rounded border-slate-300 accent-blue-600"
          />
          %
        </label>
        {pctMode ? (
          <div className="relative min-w-0 flex-1">
            <input
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={pct}
              placeholder="0"
              onChange={(e) => setPct(e.target.value === '' ? '' : String(Math.min(100, Math.max(0, Number(e.target.value) || 0))))}
              className={`${inputCls} pr-7 ${inputClassName}`}
            />
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-slate-400">%</span>
          </div>
        ) : (
          <input
            type="number"
            min={0}
            max={subtotal}
            value={discount}
            onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
            className={`${inputCls} min-w-0 flex-1 ${inputClassName}`}
          />
        )}
      </div>
      {pctMode && discount > 0 && <p className="mt-0.5 text-[11px] text-slate-500">= {formatLKR(discount)} off</p>}
    </div>
  );
}
