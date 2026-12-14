'use client';

import { Plus, Trash2 } from 'lucide-react';
import { formatLKR } from '@/lib/format';
import { BANKED_METHODS, SETTLEMENT_METHODS, type PaymentLine, type SettlementMethod } from '@/lib/types';
import { usePaymentBanks } from './usePaymentBanks';

const small = 'rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none';

const LABELS: Record<SettlementMethod, string> = {
  Cash: 'Cash',
  Card: 'Card / POS Terminal',
  'Bank Transfer': 'Bank Transfer',
};

export const sumPayments = (lines: PaymentLine[]) => Math.round(lines.reduce((s, l) => s + (Number(l.amount) || 0), 0) * 100) / 100;

/**
 * Edit one or more payment lines (Cash + Card + Bank Transfer…) against an amount due.
 * Whatever is not paid is shown as the remaining credit balance.
 */
export function PaymentLines({
  due,
  lines,
  onChange,
  allowCredit = true,
}: {
  due: number;
  lines: PaymentLine[];
  onChange: (lines: PaymentLine[]) => void;
  /** Allow leaving part of the amount unpaid (credit bill). */
  allowCredit?: boolean;
}) {
  const paid = sumPayments(lines);
  const remaining = Math.round((due - paid) * 100) / 100;
  const over = remaining < 0;

  const update = (idx: number, patch: Partial<PaymentLine>) => onChange(lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

  const addLine = () => {
    const used = new Set(lines.map((l) => l.method));
    const method = SETTLEMENT_METHODS.find((m) => !used.has(m)) ?? 'Cash';
    onChange([...lines, { method, amount: Math.max(0, remaining) }]);
  };

  /** Put whatever is still unpaid onto this line. */
  const fillRest = (idx: number) => update(idx, { amount: Math.max(0, (Number(lines[idx].amount) || 0) + remaining) });

  return (
    <div className="space-y-2">
      {lines.length === 0 && (
        <p className="rounded-lg border border-dashed border-amber-300 bg-amber-50/50 px-3 py-2 text-xs text-amber-800">
          No payment now — the full amount goes on credit.
        </p>
      )}
      {lines.map((line, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <select value={line.method} onChange={(e) => update(i, { method: e.target.value as SettlementMethod })} className={`${small} min-w-0 flex-1`}>
            {SETTLEMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {LABELS[m]}
              </option>
            ))}
          </select>
          <div className="relative w-40">
            <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-slate-400">Rs.</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={line.amount === 0 ? '' : line.amount}
              placeholder="0.00"
              onChange={(e) => update(i, { amount: Math.max(0, Number(e.target.value) || 0) })}
              className={`${small} w-full pl-9 text-right font-semibold`}
            />
          </div>
          {remaining > 0 && (
            <button
              type="button"
              onClick={() => fillRest(i)}
              className="shrink-0 text-xs font-medium text-blue-600 hover:underline"
              title="Add the remaining amount to this line"
            >
              + rest
            </button>
          )}
          <button
            type="button"
            onClick={() => onChange(lines.filter((_, x) => x !== i))}
            disabled={!allowCredit && lines.length === 1}
            className="shrink-0 text-slate-400 hover:text-rose-600 disabled:opacity-30"
            title="Remove this payment"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap gap-3">
          {lines.length < SETTLEMENT_METHODS.length && (
            <button type="button" onClick={addLine} className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline">
              <Plus className="h-3.5 w-3.5" /> Add payment method
            </button>
          )}
          {allowCredit && lines.length > 0 && (
            <button type="button" onClick={() => onChange([])} className="text-xs font-medium text-amber-700 hover:underline">
              Pay later (full credit)
            </button>
          )}
        </div>
        <div className="text-right text-xs">
          <span className="text-slate-500">Paid now: </span>
          <strong className="text-emerald-700">{formatLKR(paid)}</strong>
          {over ? (
            <span className="ml-3 font-semibold text-rose-600">Over by {formatLKR(-remaining)}</span>
          ) : remaining > 0 ? (
            <span className={`ml-3 font-semibold ${allowCredit ? 'text-amber-700' : 'text-slate-600'}`}>
              {allowCredit ? 'Balance on credit' : 'Still due'}: {formatLKR(remaining)}
            </span>
          ) : (
            <span className="ml-3 font-semibold text-emerald-700">Fully paid ✓</span>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Every payment method at once — Cash, Card, Bank Transfer and Credit (pay later) — each with its own amount box,
 * all starting empty. The cashier splits the net total across them; Credit is the part the customer pays later.
 * Without `onCreditChange` (paying off an existing credit bill) there is no Credit row and paying part of it is fine.
 */
export function PaymentGrid({
  due,
  lines,
  onChange,
  credit,
  onCreditChange,
}: {
  due: number;
  lines: PaymentLine[];
  onChange: (lines: PaymentLine[]) => void;
  credit?: number;
  onCreditChange?: (amount: number) => void;
}) {
  const withCredit = !!onCreditChange;
  credit = credit ?? 0;
  const amountOf = (m: SettlementMethod) => lines.filter((l) => l.method === m).reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const paid = sumPayments(lines);
  const remaining = Math.round((due - paid - credit) * 100) / 100;

  // Card / Bank Transfer money goes into one of the shop's banks: picked here, it is also recorded in the Bank Ledger.
  const banks = usePaymentBanks();
  const bankOf = (m: SettlementMethod) => lines.find((l) => l.method === m)?.bankId ?? null;
  // A bank transfer with only one bank set up goes to that bank.
  const defaultBank = (m: SettlementMethod) => (m === 'Bank Transfer' && banks.length === 1 ? banks[0].id : null);

  /** Rebuild the lines from one amount per method (zero amounts dropped), keeping each method's bank. */
  const setAmount = (method: SettlementMethod, amount: number) =>
    onChange(
      SETTLEMENT_METHODS.map((m) => ({
        method: m,
        amount: m === method ? amount : amountOf(m),
        bankId: bankOf(m) ?? (m === method ? defaultBank(m) : null),
      })).filter((l) => l.amount > 0),
    );
  const setBank = (method: SettlementMethod, bankId: number | null) => onChange(lines.map((l) => (l.method === method ? { ...l, bankId } : l)));

  /** Bank picker under a Card / Bank Transfer row that has an amount. */
  const bankRow = (m: SettlementMethod) => {
    if (!BANKED_METHODS.includes(m) || amountOf(m) <= 0 || !banks.length) return null;
    const missing = m === 'Bank Transfer' && !bankOf(m);
    return (
      <div key={`${m}-bank`} className="flex items-center gap-2">
        <span className="w-28 shrink-0 text-right text-[11px] text-slate-500 sm:w-40">into bank</span>
        <select
          value={bankOf(m) ?? ''}
          onChange={(e) => setBank(m, Number(e.target.value) || null)}
          title="Also recorded in the Bank Ledger for this bank"
          className={`${small} min-w-0 flex-1 py-1 text-xs ${missing ? 'border-rose-300 bg-rose-50 text-rose-700' : ''}`}
        >
          <option value="">{m === 'Bank Transfer' ? '— Pick the bank —' : '— Not into a bank —'}</option>
          {banks.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
      </div>
    );
  };

  const row = (key: string, label: React.ReactNode, amount: number, set: (v: number) => void, credit = false) => (
    <div key={key} className="flex items-center gap-2">
      <span className={`w-28 shrink-0 text-sm sm:w-40 font-medium ${credit ? 'text-amber-800' : 'text-slate-700'}`}>{label}</span>
      <div className="relative min-w-0 flex-1">
        <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-slate-400">Rs.</span>
        <input
          type="number"
          min={0}
          step="0.01"
          value={amount === 0 ? '' : amount}
          placeholder="0.00"
          onChange={(e) => set(Math.max(0, Number(e.target.value) || 0))}
          className={`${small} w-full pl-9 text-right font-semibold ${credit && amount > 0 ? 'border-amber-300 bg-amber-50 text-amber-800' : ''}`}
        />
      </div>
    </div>
  );

  return (
    <div className="space-y-2">
      {SETTLEMENT_METHODS.map((m) => [row(m, LABELS[m], amountOf(m), (v) => setAmount(m, v)), bankRow(m)])}
      {onCreditChange && row('credit', 'Credit (pay later)', credit, onCreditChange, true)}

      <div className="flex flex-wrap justify-end gap-3 pt-1 text-xs">
        <span>
          <span className="text-slate-500">Paid now: </span>
          <strong className="text-emerald-700">{formatLKR(paid)}</strong>
        </span>
        {credit > 0 && (
          <span>
            <span className="text-slate-500">On credit: </span>
            <strong className="text-amber-700">{formatLKR(credit)}</strong>
          </span>
        )}
        {remaining > 0 && !withCredit ? (
          <span className="font-semibold text-amber-700">Still on credit: {formatLKR(remaining)}</span>
        ) : remaining > 0 ? (
          <span className="font-semibold text-rose-600">Not allocated: {formatLKR(remaining)}</span>
        ) : remaining < 0 ? (
          <span className="font-semibold text-rose-600">Over by {formatLKR(-remaining)}</span>
        ) : (
          <span className="font-semibold text-emerald-700">{withCredit ? 'Balanced ✓' : 'Fully paid ✓'}</span>
        )}
      </div>
    </div>
  );
}
