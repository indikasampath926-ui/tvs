'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { lineTotal } from '@/lib/format';
import type { LineItem } from '@/lib/types';
import type { LaborStaff } from './useLaborStaff';

const small = 'rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none';
const round2 = (n: number) => Math.round(n * 100) / 100;

type Share = { staffId: number; pct: number };

/**
 * One total labour charge for the bill, divided between mechanics by percentage.
 * Each mechanic's share is saved as its own labour line (credited to their payroll);
 * any percentage not given to a mechanic stays on the bill as an unassigned labour line.
 */
export function LaborSplit({
  laborLines,
  staff,
  onChange,
}: {
  laborLines: LineItem[];
  staff: LaborStaff[];
  onChange: (laborLines: LineItem[]) => void;
}) {
  // Start from whatever labour is already on the job card / invoice.
  const [total, setTotal] = useState(() => {
    const t = round2(laborLines.reduce((s, i) => s + lineTotal(i), 0));
    return t ? String(t) : '';
  });
  const [shares, setShares] = useState<Share[]>(() => {
    const t = laborLines.reduce((s, i) => s + lineTotal(i), 0);
    const assigned = laborLines.filter((i) => i.staffId);
    if (!t || !assigned.length) return [{ staffId: 0, pct: 100 }];
    return assigned.map((i) => ({ staffId: i.staffId!, pct: round2((lineTotal(i) / t) * 100) }));
  });

  const totalNum = Math.max(0, Number(total) || 0);
  const pctSum = round2(shares.reduce((s, x) => s + (x.staffId ? x.pct : 0), 0));
  const over = pctSum > 100;

  /** Turn the total + shares into labour lines (mechanics' amounts add up exactly to the total). */
  const build = (t: number, list: Share[]): LineItem[] | null => {
    const valid = list.filter((x) => x.staffId && x.pct > 0);
    const sum = round2(valid.reduce((s, x) => s + x.pct, 0));
    if (sum > 100) return null;
    const lines: LineItem[] = valid.map((x) => {
      const person = staff.find((s) => s.id === x.staffId);
      return { type: 'labor', partId: null, staffId: x.staffId, name: person?.name ?? 'Labour', qty: 1, unitPrice: round2((t * x.pct) / 100) };
    });
    const assigned = round2(lines.reduce((s, l) => s + l.unitPrice, 0));
    if (sum === 100 && lines.length) lines[lines.length - 1].unitPrice = round2(lines[lines.length - 1].unitPrice + t - assigned);
    else if (t - assigned > 0) lines.push({ type: 'labor', partId: null, staffId: null, name: 'Labour Charges', qty: 1, unitPrice: round2(t - assigned) });
    return t > 0 ? lines : [];
  };

  const apply = (t: string, list: Share[]) => {
    setTotal(t);
    setShares(list);
    const lines = build(Math.max(0, Number(t) || 0), list);
    if (lines) onChange(lines);
  };

  // Mechanics with a fixed % (Staff & Payroll) always use it — also for labour already on the job when the staff list loads.
  useEffect(() => {
    const synced = shares.map((x) => {
      const fixed = staff.find((s) => s.id === x.staffId)?.laborPct;
      return fixed !== null && fixed !== undefined && fixed !== x.pct ? { ...x, pct: fixed } : x;
    });
    if (synced.some((x, i) => x !== shares[i])) apply(total, synced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staff]);

  const setShare = (idx: number, patch: Partial<Share>) => apply(total, shares.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
  const addMechanic = () => apply(total, [...shares, { staffId: 0, pct: Math.max(0, round2(100 - pctSum)) }]);
  const splitEqually = () => {
    const n = shares.length;
    const each = Math.floor((100 / n) * 100) / 100;
    apply(total, shares.map((x, i) => ({ ...x, pct: i === n - 1 ? round2(100 - each * (n - 1)) : each })));
  };

  return (
    <div className="space-y-2 rounded-lg border border-emerald-100 bg-emerald-50/40 p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-emerald-800">Total Labour Charge</span>
        <div className="relative w-40">
          <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-slate-400">Rs.</span>
          <input
            type="number"
            min={0}
            value={total}
            onChange={(e) => apply(e.target.value, shares)}
            placeholder="0.00"
            className={`${small} w-full pl-9 text-right font-semibold`}
          />
        </div>
      </div>

      {shares.map((x, i) => {
        // A fixed % set in Staff & Payroll can't be changed here.
        const fixed = staff.find((s) => s.id === x.staffId)?.laborPct ?? null;
        return (
          <div key={i} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
            <select
              value={x.staffId}
              onChange={(e) => {
                const sid = Number(e.target.value);
                const pct = staff.find((s) => s.id === sid)?.laborPct;
                setShare(i, pct !== null && pct !== undefined ? { staffId: sid, pct } : { staffId: sid });
              }}
              className={`${small} min-w-0 flex-1`}
            >
              <option value={0}>Select mechanic…</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id} disabled={s.id !== x.staffId && shares.some((o) => o.staffId === s.id)}>
                  {s.name} ({s.role})
                </option>
              ))}
            </select>
            <div className="relative w-20" title={fixed !== null ? 'Fixed in Staff & Payroll' : 'Share of the labour charge'}>
              <input
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={fixed !== null ? '' : x.pct}
                placeholder={fixed !== null ? 'Fixed' : undefined}
                readOnly={fixed !== null}
                onChange={(e) => fixed === null && setShare(i, { pct: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })}
                className={`${small} w-full pr-6 text-right ${fixed !== null ? 'cursor-not-allowed bg-slate-100 font-semibold text-slate-600' : ''}`}
              />
              <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-slate-400">{fixed !== null ? '🔒' : '%'}</span>
            </div>
            <button
              type="button"
              title="Remove mechanic"
              onClick={() => apply(total, shares.length > 1 ? shares.filter((_, k) => k !== i) : [{ staffId: 0, pct: 100 }])}
              className="text-slate-400 hover:text-rose-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex gap-3">
          {shares.length < staff.length && (
            <button type="button" onClick={addMechanic} className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline">
              <Plus className="h-3.5 w-3.5" /> Add mechanic
            </button>
          )}
          {shares.length > 1 && (
            <button type="button" onClick={splitEqually} className="font-medium text-blue-600 hover:underline">
              Split equally
            </button>
          )}
        </div>
        {/* Only the over-100% problem is shown (it stops the labour from updating). */}
        {over && <span className="font-semibold text-rose-600">Total is over 100% — reduce the mechanics&apos; %</span>}
      </div>
    </div>
  );
}
