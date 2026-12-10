'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { formatLKR, lineTotal } from '@/lib/format';
import type { LineItem } from '@/lib/types';
import type { LaborStaff } from './useLaborStaff';

const small = 'rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none';
const round2 = (n: number) => Math.round(n * 100) / 100;

/** A mechanic's share: a % of the total, or (amount set) a fixed amount in LKR. */
type Share = { staffId: number; pct: number; amount?: number };

/** What the share is worth for a given total. */
const valueOf = (x: Share, t: number) => (x.amount !== undefined ? x.amount : round2((t * x.pct) / 100));

/**
 * One total labour charge for the bill, divided between mechanics by percentage or by amount (LKR).
 * Each mechanic's share is saved as its own labour line (credited to their payroll);
 * whatever is not given to a mechanic stays on the bill as an unassigned labour line.
 */
export function LaborSplit({ laborLines, staff, onChange }: { laborLines: LineItem[]; staff: LaborStaff[]; onChange: (laborLines: LineItem[]) => void }) {
  // Start from whatever labour is already on the job card / invoice.
  const [total, setTotal] = useState(() => {
    const t = round2(laborLines.reduce((s, i) => s + lineTotal(i), 0));
    return t ? String(t) : '';
  });
  // Mechanics already added.
  const [shares, setShares] = useState<Share[]>(() => {
    const t = laborLines.reduce((s, i) => s + lineTotal(i), 0);
    const assigned = laborLines.filter((i) => i.staffId);
    if (!t || !assigned.length) return [];
    return assigned.map((i) => ({ staffId: i.staffId!, pct: round2((lineTotal(i) / t) * 100) }));
  });
  // The mechanic being picked in the entry row (added with the Add button).
  const [draftStaff, setDraftStaff] = useState(0);
  const [draftVal, setDraftVal] = useState('');
  // Ticked: the share box takes an amount in LKR instead of a %.
  const [byAmount, setByAmount] = useState(false);

  const totalNum = Math.max(0, Number(total) || 0);
  const given = round2(shares.reduce((s, x) => s + (x.staffId ? valueOf(x, totalNum) : 0), 0));
  const pctSum = round2(shares.reduce((s, x) => s + (x.staffId && x.amount === undefined ? x.pct : 0), 0));
  const over = given > totalNum + 0.001 || pctSum > 100;

  /** Turn the total + shares into labour lines (mechanics' amounts add up exactly to the total). */
  const build = (t: number, list: Share[]): LineItem[] | null => {
    const valid = list.filter((x) => x.staffId && valueOf(x, t) > 0);
    const lines: LineItem[] = valid.map((x) => {
      const person = staff.find((s) => s.id === x.staffId);
      return { type: 'labor', partId: null, staffId: x.staffId, name: person?.name ?? 'Labour', qty: 1, unitPrice: valueOf(x, t) };
    });
    const assigned = round2(lines.reduce((s, l) => s + l.unitPrice, 0));
    if (assigned > t + 0.001) return null;
    const allPct = valid.length > 0 && valid.every((x) => x.amount === undefined);
    // 100% split: rounding cents go to the last mechanic; otherwise the rest stays as unassigned labour.
    if (allPct && round2(valid.reduce((s, x) => s + x.pct, 0)) === 100)
      lines[lines.length - 1].unitPrice = round2(lines[lines.length - 1].unitPrice + t - assigned);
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
      return fixed !== null && fixed !== undefined && (fixed !== x.pct || x.amount !== undefined) ? { staffId: x.staffId, pct: fixed } : x;
    });
    if (synced.some((x, i) => x !== shares[i])) apply(total, synced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staff]);

  const setShare = (idx: number, patch: Partial<Share>) =>
    apply(
      total,
      shares.map((x, i) => (i === idx ? { ...x, ...patch } : x)),
    );
  // A mechanic with a fixed % in Staff & Payroll always gets that %, whatever the switch says.
  const draftFixed = staff.find((s) => s.id === draftStaff)?.laborPct ?? null;
  const draftAmount = byAmount && draftFixed === null;
  const leftAmount = Math.max(0, round2(totalNum - given));
  const leftPct = totalNum > 0 ? Math.max(0, round2((leftAmount / totalNum) * 100)) : Math.max(0, round2(100 - pctSum));
  const draftNum =
    draftFixed ??
    (draftVal === ''
      ? draftAmount
        ? leftAmount
        : leftPct
      : draftAmount
        ? Math.max(0, Number(draftVal) || 0)
        : Math.min(100, Math.max(0, Number(draftVal) || 0)));
  const draftValue = draftAmount ? draftNum : round2((totalNum * draftNum) / 100);
  const canAdd =
    !!draftStaff &&
    draftNum > 0 &&
    (draftAmount
      ? totalNum > 0 && round2(given + draftValue) <= totalNum
      : round2(pctSum + draftNum) <= 100 && (totalNum === 0 || round2(given + draftValue) <= totalNum + 0.001));
  const addMechanic = () => {
    if (!canAdd) return;
    apply(total, [...shares, draftAmount ? { staffId: draftStaff, pct: 0, amount: draftNum } : { staffId: draftStaff, pct: draftNum }]);
    setDraftStaff(0);
    setDraftVal('');
  };
  const splitEqually = () => {
    const n = shares.length;
    const each = Math.floor((100 / n) * 100) / 100;
    apply(
      total,
      shares.map((x, i) => ({ staffId: x.staffId, pct: i === n - 1 ? round2(100 - each * (n - 1)) : each })),
    );
  };

  return (
    <div className="space-y-2 rounded-lg border border-emerald-100 bg-emerald-50/40 p-2.5">
      {/* One row: total labour charge · mechanic · share (% or Rs.) · Add */}
      <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
        <span className="shrink-0 text-xs font-semibold text-emerald-800">Total Labour Charge</span>
        <div className="relative min-w-0 flex-1 sm:w-36 sm:flex-none">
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
        <select
          value={draftStaff}
          onChange={(e) => {
            setDraftStaff(Number(e.target.value));
            setDraftVal('');
          }}
          className={`${small} min-w-0 basis-full sm:flex-1 sm:basis-auto`}
        >
          <option value={0}>Select mechanic…</option>
          {staff.map((s) => (
            <option key={s.id} value={s.id} disabled={shares.some((o) => o.staffId === s.id)}>
              {s.name} ({s.role})
            </option>
          ))}
        </select>
        {/* Tick for an amount in LKR; leave unticked for a %. */}
        <label
          className="flex shrink-0 cursor-pointer items-center gap-1 text-xs font-medium text-slate-600"
          title="Tick to give this mechanic an amount in LKR instead of a %"
        >
          <input
            type="checkbox"
            checked={byAmount}
            onChange={(e) => {
              setByAmount(e.target.checked);
              setDraftVal('');
            }}
            className="h-3.5 w-3.5 rounded accent-emerald-600"
          />
          Rs.
        </label>
        <div
          className={`relative shrink-0 ${draftAmount ? 'w-28' : 'w-20'}`}
          title={draftFixed !== null ? 'Fixed % in Staff & Payroll' : draftAmount ? 'Amount for this mechanic (LKR)' : 'Share of the labour charge (%)'}
        >
          {draftAmount && <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-slate-400">Rs.</span>}
          <input
            type="number"
            min={0}
            max={draftAmount ? undefined : 100}
            step="0.01"
            value={draftFixed !== null ? draftFixed : draftVal}
            placeholder={String(draftAmount ? leftAmount : leftPct)}
            readOnly={draftFixed !== null}
            onChange={(e) => setDraftVal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addMechanic();
              }
            }}
            className={`${small} w-full text-right ${draftAmount ? 'pl-9' : 'pr-6'} ${draftFixed !== null ? 'cursor-not-allowed bg-slate-100 font-semibold text-slate-600' : ''}`}
          />
          {!draftAmount && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-slate-400">%</span>}
        </div>
        <button
          type="button"
          onClick={addMechanic}
          disabled={!canAdd}
          title={
            !draftStaff
              ? 'Pick a mechanic first'
              : draftAmount && !totalNum
                ? 'Type the Total Labour Charge first'
                : !canAdd
                  ? 'More than the labour charge left'
                  : 'Add this mechanic'
          }
          className="inline-flex flex-1 shrink-0 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50 sm:flex-none"
        >
          <Plus className="h-3.5 w-3.5" /> Add
        </button>
      </div>

      {/* Mechanics added: their % or amount, and what they get. */}
      {shares.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {shares.map((x, i) => {
            const person = staff.find((s) => s.id === x.staffId);
            const fixed = person?.laborPct ?? null;
            const isAmount = x.amount !== undefined;
            return (
              <span key={x.staffId} className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-white py-0.5 pr-1.5 pl-2.5 text-xs">
                <b className="font-semibold text-slate-800">{person?.name ?? 'Mechanic'}</b>
                {isAmount && <span className="text-slate-400">Rs.</span>}
                <input
                  type="number"
                  min={0}
                  max={isAmount ? undefined : 100}
                  step="0.01"
                  value={isAmount ? x.amount : x.pct}
                  readOnly={fixed !== null}
                  title={fixed !== null ? 'Fixed in Staff & Payroll' : isAmount ? 'Change the amount' : 'Change the %'}
                  onChange={(e) => {
                    if (fixed !== null) return;
                    const v = Math.max(0, Number(e.target.value) || 0);
                    setShare(i, isAmount ? { amount: v } : { pct: Math.min(100, v) });
                  }}
                  className={`${isAmount ? 'w-16' : 'w-12'} rounded border border-transparent bg-transparent text-right text-xs hover:border-slate-200 focus:border-blue-500 focus:outline-none`}
                />
                {isAmount ? (
                  <span className="text-emerald-700">{totalNum ? `· ${round2(((x.amount ?? 0) / totalNum) * 100)}%` : ''}</span>
                ) : (
                  <>
                    <span className="text-slate-400">%</span>
                    <span className="text-emerald-700">· {formatLKR(valueOf(x, totalNum))}</span>
                  </>
                )}
                <button
                  type="button"
                  title="Remove mechanic"
                  onClick={() =>
                    apply(
                      total,
                      shares.filter((_, k) => k !== i),
                    )
                  }
                  className="text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </span>
            );
          })}
          {shares.length > 1 && (
            <button type="button" onClick={splitEqually} className="ml-1 text-xs font-medium text-blue-600 hover:underline">
              Split equally
            </button>
          )}
        </div>
      )}
      {/* Only the "too much given" problem is shown (it stops the labour from updating). */}
      {over && <p className="text-xs font-semibold text-rose-600">The mechanics get more than the Total Labour Charge — reduce their % or amounts</p>}
    </div>
  );
}
