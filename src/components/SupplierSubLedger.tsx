'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Truck } from 'lucide-react';
import { getSupplierAccount } from '@/actions/supplier-accounts';
import { Badge, EmptyRow, Modal, theadRowCls } from './ui';
import { useCan } from './Permissions';
import { formatLKR } from '@/lib/format';
import type { SupplierAccount, SupplierPaymentGroup } from '@/lib/supplier-accounts';

type Scope = 'bank' | 'cash' | 'all';
const SCOPE_LABEL: Record<Scope, string> = { bank: 'Paid from banks', cash: 'Paid in cash', all: 'All payments' };

/** A supplier's name in a ledger row: opens their sub-ledger. */
export function SupplierChip({ name, onOpen }: { name: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`Open ${name}'s supplier sub-ledger`}
      className="mt-0.5 inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
    >
      <Truck className="h-3 w-3" /> {name}
    </button>
  );
}

/** Bank / Cash Ledger → "By Supplier": supplier payments in the period shown, totalled per supplier. */
export function SupplierBreakdownModal({
  open,
  onClose,
  groups,
  period,
  ledger,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  groups: SupplierPaymentGroup[];
  period: string;
  ledger: 'bank' | 'cash';
  onPick: (supplierId: number) => void;
}) {
  const total = groups.reduce((s, g) => s + g.total, 0);
  return (
    <Modal open={open} onClose={onClose} title={`Supplier payments by supplier — ${period}`} size="max-w-2xl">
      <div className="p-5">
        <p className="mb-3 text-xs text-slate-500">
          Payments to suppliers {ledger === 'bank' ? 'withdrawn from the bank(s) shown' : 'paid in cash'} in this period. Click a supplier for their sub-ledger.
        </p>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className={theadRowCls}>
              <th className="px-3 py-2">Supplier</th>
              <th className="px-3 py-2 text-right">Payments</th>
              <th className="px-3 py-2 text-right">Total paid</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {groups.length === 0 && <EmptyRow colSpan={3}>No supplier payments in this period.</EmptyRow>}
            {groups.map((g) => (
              <tr key={g.supplierId} onClick={() => onPick(g.supplierId)} className="cursor-pointer hover:bg-slate-50">
                <td className="px-3 py-2 font-semibold text-blue-700">{g.supplierName}</td>
                <td className="px-3 py-2 text-right text-slate-600">{g.count}</td>
                <td className="px-3 py-2 text-right font-semibold">{formatLKR(g.total)}</td>
              </tr>
            ))}
          </tbody>
          {groups.length > 0 && (
            <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-bold">
              <tr>
                <td className="px-3 py-2">Total</td>
                <td className="px-3 py-2 text-right">{groups.reduce((s, g) => s + g.count, 0)}</td>
                <td className="px-3 py-2 text-right">{formatLKR(total)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </Modal>
  );
}

/**
 * A supplier's sub-ledger, opened from the Bank / Cash Ledger: what was billed and paid, the balance still owed, and the
 * payment history — this ledger's payments first, or every payment.
 */
export function SupplierSubLedgerModal({ supplierId, ledger, onClose }: { supplierId: number | null; ledger: 'bank' | 'cash'; onClose: () => void }) {
  return (
    <Modal open={!!supplierId} onClose={onClose} title="Supplier sub-ledger" size="max-w-4xl">
      {supplierId && <SubLedger key={supplierId} supplierId={supplierId} ledger={ledger} />}
    </Modal>
  );
}

function SubLedger({ supplierId, ledger }: { supplierId: number; ledger: 'bank' | 'cash' }) {
  const can = useCan();
  const [acc, setAcc] = useState<SupplierAccount | null>(null);
  const [error, setError] = useState('');
  const [scope, setScope] = useState<Scope>(ledger);
  useEffect(() => {
    let alive = true;
    getSupplierAccount(supplierId)
      .then((a) => alive && setAcc(a))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : 'Could not load the supplier.'));
    return () => {
      alive = false;
    };
  }, [supplierId]);

  if (error) return <p className="p-6 text-sm text-rose-600">{error}</p>;
  if (!acc) return <p className="p-6 text-sm text-slate-500">Loading…</p>;

  const pays = acc.payments.filter((p) => scope === 'all' || (scope === 'bank' ? !!p.bankTxnId : p.method === 'Cash'));
  const shownTotal = pays.reduce((s, p) => s + p.amount, 0);
  const open = acc.bills.filter((b) => b.total - b.paid > 0.005);
  const card = 'rounded-lg border border-slate-200 bg-white p-3';
  const cap = 'text-[10px] font-semibold tracking-wider text-slate-500 uppercase';

  return (
    <div className="space-y-4 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">{acc.supplier.name}</h3>
          {acc.supplier.phone && <p className="text-xs text-slate-500">{acc.supplier.phone}</p>}
        </div>
        {can('purchases') && (
          <Link href={`/inventory/purchases?tab=ledger&supplier=${acc.supplier.id}`} className="text-xs font-semibold text-blue-600 hover:underline">
            Open full Supplier Ledger →
          </Link>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className={card}>
          <p className={cap}>Billed</p>
          <p className="font-bold text-slate-900">{formatLKR(acc.billed)}</p>
          <p className="text-[11px] text-slate-500">{acc.bills.length} bill(s)</p>
        </div>
        <div className={card}>
          <p className={cap}>Paid</p>
          <p className="font-bold text-emerald-700">{formatLKR(acc.paid)}</p>
          <p className="text-[11px] text-slate-500">
            Bank {formatLKR(acc.paidByBank)} • Cash {formatLKR(acc.paidInCash)}
          </p>
        </div>
        <div className={card}>
          <p className={cap}>Balance due</p>
          <p className={`font-bold ${acc.balance > 0.005 ? 'text-amber-700' : 'text-emerald-700'}`}>{formatLKR(acc.balance)}</p>
          <p className="text-[11px] text-slate-500">{open.length} bill(s) open</p>
        </div>
        <div className={card}>
          <p className={cap}>{SCOPE_LABEL[scope]}</p>
          <p className="font-bold text-slate-900">{formatLKR(shownTotal)}</p>
          <p className="text-[11px] text-slate-500">{pays.length} payment(s)</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(['bank', 'cash', 'all'] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setScope(s)}
            className={`rounded-lg px-3 py-1 text-xs font-semibold ${scope === s ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'}`}
          >
            {SCOPE_LABEL[s]}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase">
            <tr>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Bill</th>
              <th className="px-3 py-2">Method</th>
              <th className="px-3 py-2">Paid from</th>
              <th className="px-3 py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {pays.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-5 text-center text-slate-400">
                  No payments here.
                </td>
              </tr>
            )}
            {[...pays].reverse().map((p) => (
              <tr key={p.id} className="align-top">
                <td className="px-3 py-2 whitespace-nowrap text-slate-600">{p.date}</td>
                <td className="px-3 py-2 font-semibold text-slate-800">{p.billNo ? `Invoice ${p.billNo}` : 'Invoice (no number)'}</td>
                <td className="px-3 py-2">
                  {p.method}
                  {p.chequeNo ? ` #${p.chequeNo}` : ''}
                  {p.method === 'Cheque' && p.chequeStatus === 'Pending' && <span className="ml-1 font-semibold text-blue-700">(not cleared)</span>}
                  {p.note && <div className="text-[11px] text-slate-500">{p.note}</div>}
                </td>
                <td className="px-3 py-2 text-slate-600">{p.bankName ?? (p.method === 'Cash' ? 'Cash Ledger' : '—')}</td>
                <td className="px-3 py-2 text-right font-semibold whitespace-nowrap text-emerald-700">{formatLKR(p.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {open.length > 0 && (
        <div>
          <h4 className="mb-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase">Still owed</h4>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
            {open.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span>
                  <span className="font-semibold text-slate-800">{b.billNo ? `Invoice ${b.billNo}` : 'Invoice (no number)'}</span> • {b.billDate}
                  {b.dueDate && <span className="text-slate-500"> • due {b.dueDate}</span>} <Badge cls="border-slate-200 bg-slate-50 text-slate-600">{b.paymentType}</Badge>
                </span>
                <span className="font-semibold text-amber-700">{formatLKR(b.total - b.paid)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
