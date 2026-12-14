'use client';

import { useEffect, useState } from 'react';
import { formatLKR } from '@/lib/format';

const small = 'rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none';
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A line's discount in rupees, or — with "%" ticked — as a percentage of qty × unit price (like the Bill Discount).
 * `discount` / `onChange` are always LKR (what is saved); a % discount follows the line as its qty or price changes.
 */
export function LineDiscountInput({
  gross,
  discount,
  onChange,
  inputCls = small,
}: {
  gross: number;
  discount: number;
  onChange: (lkr: number) => void;
  /** Box style, so it matches the table it sits in. */
  inputCls?: string;
}) {
  const [pctMode, setPctMode] = useState(false);
  const [pct, setPct] = useState('');

  // Keep a % discount in step with qty × price.
  useEffect(() => {
    if (pctMode) onChange(round2((gross * (Number(pct) || 0)) / 100));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gross, pctMode, pct]);

  return (
    <div className="flex items-center gap-1.5 sm:justify-end">
      <label
        className="flex shrink-0 cursor-pointer items-center gap-0.5 text-[11px] font-semibold text-slate-600"
        title="Tick to enter this line's discount as a percentage"
      >
        <input
          type="checkbox"
          checked={pctMode}
          onChange={(e) => {
            const on = e.target.checked;
            setPctMode(on);
            // Carry the current discount over to the other unit.
            if (on) setPct(gross > 0 && discount > 0 ? String(round2((discount / gross) * 100)) : '');
          }}
          className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-600"
        />
        %
      </label>
      {pctMode ? (
        <div className="relative w-full sm:w-20">
          <input
            type="number"
            min={0}
            max={100}
            step="0.01"
            value={pct}
            placeholder="0"
            onChange={(e) => setPct(e.target.value === '' ? '' : String(Math.min(100, Math.max(0, Number(e.target.value) || 0))))}
            title={discount > 0 ? `= ${formatLKR(discount)} off` : 'Discount on this line (%)'}
            className={`${inputCls} w-full pr-6 text-right`}
          />
          <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[11px] text-slate-400">%</span>
        </div>
      ) : (
        <input
          type="number"
          min={0}
          max={gross}
          value={discount || ''}
          placeholder="0"
          onChange={(e) => onChange(Math.min(gross, Math.max(0, Number(e.target.value) || 0)))}
          title="Discount on this line (Rs.)"
          className={`${inputCls} w-full text-right sm:w-20`}
        />
      )}
    </div>
  );
}
