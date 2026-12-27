'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, Search } from 'lucide-react';
import { InfoTip } from '@/components/InfoTip';
import { SearchSelect } from '@/components/SearchSelect';
import { Badge, EmptyRow, btn, cardCls, inputCls, labelCls, theadRowCls } from '@/components/ui';
import { downloadCsv } from '@/lib/csv';
import { formatLKR, isoDate } from '@/lib/format';
import type { Part, PurchaseInvoice, Supplier } from '@/lib/types';
import { PurchaseDetailModal } from './PurchaseDetailModal';
import {
  LEDGER_KIND_HINT,
  buildStatement,
  summarize,
  type LedgerEntry,
  type LedgerKind,
  type LedgerPending,
  type LedgerSummary,
} from '@/lib/supplier-ledger';

const KIND_CLS: Record<LedgerKind, string> = {
  Purchase: 'border-amber-200 bg-amber-50 text-amber-800',
  Payment: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  'Warranty Sent': 'border-rose-200 bg-rose-50 text-rose-700',
  'Warranty Received': 'border-violet-200 bg-violet-50 text-violet-700',
  'Warranty Returned': 'border-slate-200 bg-slate-100 text-slate-600',
};
const PENDING_CLS: Record<LedgerPending['kind'], string> = {
  'Credit Due': 'border-amber-200 bg-amber-50 text-amber-800',
  Cheque: 'border-blue-200 bg-blue-50 text-blue-700',
  'Replacement Due': 'border-violet-200 bg-violet-50 text-violet-700',
};
const money = (v: number) => (v ? formatLKR(v) : '—');
const qty = (v: number) => (v ? String(v) : '—');

/** Purchases → Supplier Ledger: every supplier's position, and one supplier's statement (money + warranty movements). */
export function SupplierLedger({
  suppliers,
  entries,
  pending,
  purchases,
  parts,
  initialSupplierId,
}: {
  suppliers: Supplier[];
  entries: LedgerEntry[];
  pending: LedgerPending[];
  /** Supplier invoices with their lines (an invoice no. opens its breakdown). */
  purchases: PurchaseInvoice[];
  parts: Part[];
  /** Open straight on this supplier's ledger (deep link from the Bank / Cash Ledger). */
  initialSupplierId?: number;
}) {
  const [supplierId, setSupplierId] = useState<number | null>(initialSupplierId ?? null);
  const [q, setQ] = useState('');

  const bySupplier = useMemo(() => {
    const m = new Map<number, { entries: LedgerEntry[]; pending: LedgerPending[] }>();
    const get = (id: number) => m.get(id) ?? m.set(id, { entries: [], pending: [] }).get(id)!;
    for (const e of entries) get(e.supplierId).entries.push(e);
    for (const p of pending) get(p.supplierId).pending.push(p);
    return m;
  }, [entries, pending]);

  const overview = useMemo(
    () =>
      suppliers
        .filter((s) => bySupplier.has(s.id))
        .map((s) => ({ supplier: s, sum: summarize(bySupplier.get(s.id)!.entries, bySupplier.get(s.id)!.pending) }))
        .sort((a, b) => b.sum.balanceDue - a.sum.balanceDue || a.supplier.name.localeCompare(b.supplier.name)),
    [suppliers, bySupplier],
  );
  const total = useMemo(() => summarize(entries, pending), [entries, pending]);
  const shown = overview.filter((o) => !q.trim() || o.supplier.name.toLowerCase().includes(q.trim().toLowerCase()));

  const selected = suppliers.find((s) => s.id === supplierId) ?? null;
  if (selected) {
    const data = bySupplier.get(selected.id) ?? { entries: [], pending: [] };
    return (
      <Statement key={selected.id} supplier={selected} entries={data.entries} pending={data.pending} purchases={purchases} parts={parts} onBack={() => setSupplierId(null)} />
    );
  }

  return (
    <div className="space-y-4">
      <SummaryCards sum={total} label="All suppliers" />
      <div className={`${cardCls} flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between`}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Supplier…" className={`${inputCls} w-56 py-1.5 pl-8 text-xs`} />
          </div>
          <div className="w-72">
            <SearchSelect
              options={suppliers.map((s) => ({ value: s.id, label: s.name, hint: s.phone ?? undefined }))}
              value={supplierId ?? 0}
              onChange={(v) => setSupplierId(v || null)}
              placeholder="Open a supplier's ledger…"
            />
          </div>
        </div>
        <span className="flex items-center gap-1 text-xs text-slate-500">
          How it works
          <InfoTip width="max-w-sm">
            <strong>Credit</strong> = supplier invoices (what we owe). <strong>Debit</strong> = payments made. <strong>Balance due</strong> = credits −
            debits. Warranty movements are free of charge: claims sent and parts returned are <strong>outflow</strong>, replacement parts received
            are <strong>inflow</strong>. They are counted by quantity and valued at catalog cost for information — they never change the balance.
          </InfoTip>
        </span>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Supplier</th>
                <th className="px-4 py-3 text-right">Purchases (Cr)</th>
                <th className="px-4 py-3 text-right">Payments (Dr)</th>
                <th className="px-4 py-3 text-right">Balance Due</th>
                <th className="px-4 py-3 text-right">Pending Settlement</th>
                <th className="px-4 py-3 text-center">Warranty Out / In</th>
                <th className="px-4 py-3 text-center">Replacements Due</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.length === 0 && <EmptyRow colSpan={7}>{overview.length ? 'No supplier matches.' : 'No supplier transactions yet.'}</EmptyRow>}
              {shown.map(({ supplier, sum }) => (
                <tr key={supplier.id} onClick={() => setSupplierId(supplier.id)} className="cursor-pointer hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-blue-700">{supplier.name}</div>
                    {supplier.phone && <div className="text-[11px] text-slate-500">{supplier.phone}</div>}
                  </td>
                  <td className="px-4 py-3 text-right">{money(sum.credits)}</td>
                  <td className="px-4 py-3 text-right">{money(sum.debits)}</td>
                  <td className={`px-4 py-3 text-right font-bold ${sum.balanceDue > 0.005 ? 'text-amber-700' : sum.balanceDue < -0.005 ? 'text-blue-700' : 'text-emerald-700'}`}>
                    {formatLKR(sum.balanceDue)}
                  </td>
                  <td className="px-4 py-3 text-right text-xs">
                    {sum.pendingCredit > 0 && <div>Credit {formatLKR(sum.pendingCredit)}</div>}
                    {sum.overdueCredit > 0 && <div className="font-semibold text-rose-700">Overdue {formatLKR(sum.overdueCredit)}</div>}
                    {sum.pendingCheques > 0 && <div className="text-blue-700">Cheques {formatLKR(sum.pendingCheques)}</div>}
                    {!sum.pendingCredit && !sum.pendingCheques && <span className="text-slate-400">—</span>}
                  </td>
                  <td className="px-4 py-3 text-center text-xs">
                    {sum.warrantyOut || sum.warrantyIn ? (
                      <>
                        <span className="font-semibold text-rose-700">{sum.warrantyOut}</span> / <span className="font-semibold text-violet-700">{sum.warrantyIn}</span>
                      </>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center text-xs">
                    {sum.pendingReplacements ? (
                      <span className="font-semibold text-violet-700">
                        {sum.pendingReplacements} <span className="font-normal text-slate-500">({formatLKR(sum.pendingReplacementValue)})</span>
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function SummaryCards({ sum, label }: { sum: LedgerSummary; label: string }) {
  const card = 'rounded-xl border border-slate-200 bg-white p-3.5';
  const cap = 'text-[11px] font-semibold tracking-wider text-slate-500 uppercase';
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div className={card}>
        <p className={cap}>{label} — Balance Due</p>
        <p className={`mt-1 text-xl font-bold ${sum.balanceDue > 0.005 ? 'text-amber-700' : 'text-emerald-700'}`}>{formatLKR(sum.balanceDue)}</p>
        <p className="mt-0.5 text-[11px] text-slate-500">
          Credits {formatLKR(sum.credits)} − Debits {formatLKR(sum.debits)}
        </p>
      </div>
      <div className={card}>
        <p className={cap}>Pending Settlements</p>
        <p className="mt-1 text-xl font-bold text-slate-900">{formatLKR(sum.pendingCredit + sum.pendingCheques)}</p>
        <p className="mt-0.5 text-[11px] text-slate-500">
          Credit {formatLKR(sum.pendingCredit)}
          {sum.overdueCredit > 0 && <span className="font-semibold text-rose-700"> (overdue {formatLKR(sum.overdueCredit)})</span>} • Cheques{' '}
          {formatLKR(sum.pendingCheques)}
        </p>
      </div>
      <div className={card}>
        <p className={cap}>Warranty Out / In</p>
        <p className="mt-1 text-xl font-bold">
          <span className="text-rose-700">{sum.warrantyOut}</span> <span className="text-slate-300">/</span> <span className="text-violet-700">{sum.warrantyIn}</span>
        </p>
        <p className="mt-0.5 text-[11px] text-slate-500">
          At cost: out {formatLKR(sum.warrantyOutValue)} • in {formatLKR(sum.warrantyInValue)}
        </p>
      </div>
      <div className={card}>
        <p className={cap}>Replacements Due</p>
        <p className="mt-1 text-xl font-bold text-violet-700">{sum.pendingReplacements}</p>
        <p className="mt-0.5 text-[11px] text-slate-500">On order from the supplier • {formatLKR(sum.pendingReplacementValue)} at cost</p>
      </div>
    </div>
  );
}

function Statement({
  supplier,
  entries,
  pending,
  purchases,
  parts,
  onBack,
}: {
  supplier: Supplier;
  entries: LedgerEntry[];
  pending: LedgerPending[];
  purchases: PurchaseInvoice[];
  parts: Part[];
  onBack: () => void;
}) {
  const [billId, setBillId] = useState<number | null>(null);
  const bill = purchases.find((p) => p.id === billId) ?? null;
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [kind, setKind] = useState<'all' | 'money' | 'warranty'>('all');
  const sum = useMemo(() => summarize(entries, pending), [entries, pending]);
  const st = useMemo(() => buildStatement(entries, from, to), [entries, from, to]);
  const rows = st.rows.filter((r) => kind === 'all' || (kind === 'money' ? r.credit || r.debit : r.qtyOut || r.qtyIn || r.kind.startsWith('Warranty')));

  const exportCsv = () =>
    downloadCsv(`supplier-ledger-${supplier.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${isoDate()}.csv`, [
      ['Supplier', supplier.name],
      ['Period', `${from || 'start'} to ${to || isoDate()}`],
      [],
      ['Date', 'Entry', 'Reference', 'Details', 'Debit (paid)', 'Credit (owed)', 'Balance Due', 'Warranty Out (qty)', 'Warranty In (qty)', 'Warranty value at cost', 'Note'],
      ['', 'Opening balance', '', '', '', '', st.opening, '', '', '', ''],
      ...st.rows.map((r) => [r.date, r.kind, r.ref, r.details, r.debit || '', r.credit || '', r.balance, r.qtyOut || '', r.qtyIn || '', r.value || '', r.note ?? '']),
      ['', 'Totals', '', '', st.debits, st.credits, st.closing, st.qtyOut, st.qtyIn, '', ''],
      [],
      ['Pending settlements'],
      ['Type', 'Reference', 'Details', 'Date', 'Amount', 'Qty', 'Overdue'],
      ...pending.map((p) => [p.kind, p.ref, p.details, p.date ?? '', p.amount, p.qty || '', p.overdue ? 'Yes' : '']),
    ]);

  return (
    <div className="space-y-4">
      <div className={`${cardCls} flex flex-col gap-3 p-4 lg:flex-row lg:items-end lg:justify-between`}>
        <div className="flex flex-wrap items-end gap-3">
          <button type="button" onClick={onBack} className={btn('secondary')}>
            <ArrowLeft className="h-4 w-4" /> All suppliers
          </button>
          <div>
            <h2 className="text-base font-bold text-slate-900">{supplier.name}</h2>
            <p className="text-xs text-slate-500">{[supplier.phone, supplier.address].filter(Boolean).join(' • ') || 'Supplier ledger'}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label>
            <span className={labelCls}>From</span>
            <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={`${inputCls} py-1.5 text-xs`} />
          </label>
          <label>
            <span className={labelCls}>To</span>
            <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={`${inputCls} py-1.5 text-xs`} />
          </label>
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={`${inputCls} w-auto py-1.5 text-xs`} aria-label="Show">
            <option value="all">All entries</option>
            <option value="money">Purchases & payments</option>
            <option value="warranty">Warranty only</option>
          </select>
          <button type="button" onClick={exportCsv} className={btn('secondary')}>
            <Download className="h-4 w-4" /> Excel
          </button>
        </div>
      </div>

      <SummaryCards sum={sum} label="All time" />

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Entry</th>
                <th className="px-4 py-3">Reference / Details</th>
                <th className="px-4 py-3 text-right">Debit (Paid)</th>
                <th className="px-4 py-3 text-right">Credit (Owed)</th>
                <th className="px-4 py-3 text-right">Balance Due</th>
                <th className="px-4 py-3 text-center" title="Warranty parts out to the supplier (claims sent, parts returned)">
                  Warranty Out
                </th>
                <th className="px-4 py-3 text-center" title="Warranty replacement parts received">
                  Warranty In
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="bg-slate-50/70 text-xs">
                <td className="px-4 py-2 text-slate-500">{from || '—'}</td>
                <td className="px-4 py-2 font-semibold text-slate-600" colSpan={4}>
                  Opening balance
                </td>
                <td className="px-4 py-2 text-right font-semibold">{formatLKR(st.opening)}</td>
                <td colSpan={2} />
              </tr>
              {rows.length === 0 && <EmptyRow colSpan={8}>No entries in this period.</EmptyRow>}
              {rows.map((r, i) => (
                <tr key={`${r.kind}-${r.ref}-${r.date}-${i}`} className="align-top">
                  <td className="px-4 py-2.5 text-xs whitespace-nowrap text-slate-600">{r.date}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <span title={LEDGER_KIND_HINT[r.kind]}>
                      <Badge cls={KIND_CLS[r.kind]}>{r.kind}</Badge>
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-xs">
                    {r.purchaseId ? (
                      <button
                        type="button"
                        onClick={() => setBillId(r.purchaseId)}
                        className="font-semibold text-blue-700 hover:underline"
                        title="Show the invoice's line items"
                      >
                        {r.ref}
                      </button>
                    ) : r.href ? (
                      <Link href={r.href} className="font-semibold text-blue-700 hover:underline">
                        {r.ref}
                      </Link>
                    ) : (
                      <span className="font-semibold text-slate-800">{r.ref}</span>
                    )}
                    <div className="text-slate-500">{r.details}</div>
                    {r.value > 0 && <div className="text-[11px] text-slate-400">≈ {formatLKR(r.value)} at cost • no charge</div>}
                    {r.note && <div className="text-[11px] font-semibold text-blue-700">{r.note}</div>}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap text-emerald-700">{money(r.debit)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap text-amber-800">{money(r.credit)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap">{formatLKR(r.balance)}</td>
                  <td className="px-4 py-2.5 text-center font-semibold text-rose-700">{qty(r.qtyOut)}</td>
                  <td className="px-4 py-2.5 text-center font-semibold text-violet-700">{qty(r.qtyIn)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 text-sm font-bold">
                <td className="px-4 py-3" colSpan={3}>
                  Totals {from || to ? `(${from || 'start'} → ${to || 'today'})` : ''}
                </td>
                <td className="px-4 py-3 text-right text-emerald-700">{formatLKR(st.debits)}</td>
                <td className="px-4 py-3 text-right text-amber-800">{formatLKR(st.credits)}</td>
                <td className="px-4 py-3 text-right">{formatLKR(st.closing)}</td>
                <td className="px-4 py-3 text-center text-rose-700">{st.qtyOut}</td>
                <td className="px-4 py-3 text-center text-violet-700">{st.qtyIn}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <h3 className="flex items-center gap-1.5 border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">
          Pending Settlements ({pending.length})
          <InfoTip>Credit still owed on bills, cheques not cleared yet, and warranty replacement parts still on order from this supplier.</InfoTip>
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Reference / Details</th>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pending.length === 0 && <EmptyRow colSpan={4}>Nothing pending with {supplier.name}.</EmptyRow>}
              {pending.map((p, i) => (
                <tr key={`${p.kind}-${p.ref}-${i}`}>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <Badge cls={PENDING_CLS[p.kind]}>{p.kind}</Badge>
                    {p.overdue && <span className="ml-1.5 text-[11px] font-semibold text-rose-700">Overdue</span>}
                  </td>
                  <td className="px-4 py-2.5 text-xs">
                    {p.purchaseId ? (
                      <button type="button" onClick={() => setBillId(p.purchaseId)} className="font-semibold text-blue-700 hover:underline" title="Show the invoice's line items">
                        {p.ref}
                      </button>
                    ) : (
                      <div className="font-semibold text-slate-800">{p.ref}</div>
                    )}
                    <div className="text-slate-500">{p.details}</div>
                  </td>
                  <td className="px-4 py-2.5 text-xs whitespace-nowrap text-slate-600">{p.date ?? '—'}</td>
                  <td className="px-4 py-2.5 text-right text-xs font-semibold whitespace-nowrap">
                    {p.kind === 'Replacement Due' ? (
                      <span className="text-violet-700">
                        {p.qty} part(s) <span className="font-normal text-slate-500">≈ {formatLKR(p.amount)} at cost</span>
                      </span>
                    ) : (
                      formatLKR(p.amount)
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <PurchaseDetailModal bill={bill} parts={parts} onClose={() => setBillId(null)} />
    </div>
  );
}
