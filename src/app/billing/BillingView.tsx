'use client';

import { useMemo, useState } from 'react';
import { Clock, Printer, Search } from 'lucide-react';
import { recordCreditPayment } from '@/actions/billing';
import { InvoicePrintModal, describePaymentMethods, invoiceBalance as balanceOf } from '@/components/InvoicePrint';
import { PaymentGrid, sumPayments } from '@/components/PaymentLines';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, formToObject, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { formatLKR, isoDate } from '@/lib/format';
import type { Bike, Customer, Invoice, Part, PaymentLine } from '@/lib/types';

type Props = { invoices: Invoice[]; customers: Customer[]; bikes: Bike[]; parts: Part[]; initialTab: 'all' | 'credit' };

/** Where a bill came from: a job card, a counter parts sale, or any other invoice (POS). */
type BillKind = 'job' | 'parts' | 'other';
const kindOf = (i: Invoice): BillKind => (i.jobCardId ? 'job' : i.isPartsSale ? 'parts' : 'other');
const KINDS: { key: 'all' | BillKind; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'job', label: 'Job Cards' },
  { key: 'parts', label: 'Parts Sales' },
  { key: 'other', label: 'Other bills' },
];
const KIND_BADGE: Record<BillKind, { label: string; cls: string }> = {
  job: { label: 'Job Card', cls: 'border-blue-200 bg-blue-50 text-blue-700' },
  parts: { label: 'Parts Sale', cls: 'border-violet-200 bg-violet-50 text-violet-700' },
  other: { label: 'Other', cls: 'border-slate-200 bg-slate-50 text-slate-600' },
};
type DueFilter = 'any' | 'overdue' | 'week' | 'notdue';

export function BillingView({ invoices, customers, bikes, parts, initialTab }: Props) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | BillKind>('all');
  const [due, setDue] = useState<DueFilter>('any');
  const [receipt, setReceipt] = useState<Invoice | null>(null);
  const [payFor, setPayFor] = useState<Invoice | null>(null);

  // The ledger lists credit bills only (invoices with an unpaid balance).
  const credit = useMemo(() => invoices.filter((i) => balanceOf(i) > 0), [invoices]);
  const counts = useMemo(() => {
    const c = { all: credit.length, job: 0, parts: 0, other: 0 };
    for (const i of credit) c[kindOf(i)]++;
    return c;
  }, [credit]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const today = isoDate();
    const inWeek = isoDate(7);
    return credit.filter((i) => {
      if (kind !== 'all' && kindOf(i) !== kind) return false;
      if (due === 'overdue' && !(i.dueDate < today)) return false;
      if (due === 'week' && !(i.dueDate >= today && i.dueDate <= inWeek)) return false;
      if (due === 'notdue' && !(i.dueDate >= today)) return false;
      if (s && ![i.invoiceNumber, i.customerName, i.plateNumber, i.customerPhone, i.jobNumber ?? ''].some((v) => (v ?? '').toLowerCase().includes(s)))
        return false;
      return true;
    });
  }, [q, kind, due, credit]);
  const filtered = kind !== 'all' || due !== 'any' || q.trim() !== '';
  // The card follows the filters, so it shows e.g. what parts-sale customers still owe.
  const totals = { outstanding: shown.reduce((s, i) => s + balanceOf(i), 0) };

  return (
    <>
      {/* Same look as the Dashboard's "Unpaid Credit Balance" card. */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className={`${cardCls} p-4`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Unpaid Credit Balance</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 truncate text-xl font-bold text-amber-700 sm:text-2xl">{formatLKR(totals.outstanding)}</p>
          <p className="mt-1 text-xs text-slate-500">
            Across {shown.length} credit invoice{shown.length === 1 ? '' : 's'}
            {filtered && ' (filtered)'}
          </p>
        </div>
      </div>

      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center`}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Invoice #, customer, plate, job…"
              className={`${inputCls} w-56 py-1.5 pl-8 text-xs`}
            />
          </div>
          <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Bill type">
            {KINDS.map((k) => (
              <button
                key={k.key}
                type="button"
                role="tab"
                aria-selected={kind === k.key}
                onClick={() => setKind(k.key)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${kind === k.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
              >
                {k.label} <span className="text-slate-400">({counts[k.key]})</span>
              </button>
            ))}
          </div>
          <select value={due} onChange={(e) => setDue(e.target.value as DueFilter)} className={`${inputCls} w-auto py-1.5 text-xs`} aria-label="Due date">
            <option value="any">Any due date</option>
            <option value="overdue">Overdue</option>
            <option value="week">Due in next 7 days</option>
            <option value="notdue">Not yet due</option>
          </select>
          {filtered && (
            <button
              type="button"
              onClick={() => {
                setQ('');
                setKind('all');
                setDue('any');
              }}
              className="text-xs font-medium text-blue-600 hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Invoice #</th>
                <th className="px-4 py-3">Customer & Bike</th>
                <th className="px-4 py-3">Date / Due Date</th>
                <th className="px-4 py-3">Total Bill</th>
                <th className="px-4 py-3">Paid</th>
                <th className="px-4 py-3">Credit Balance</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {shown.length === 0 && <EmptyRow colSpan={8}>{filtered ? 'No credit bills match these filters.' : 'No outstanding credit bills. 🎉'}</EmptyRow>}
              {shown.map((inv) => {
                const bal = balanceOf(inv);
                const overdue = bal > 0 && inv.dueDate < isoDate();
                return (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5 font-semibold whitespace-nowrap text-slate-900">
                      {inv.invoiceNumber}
                      <Badge cls={`ml-2 align-middle ${KIND_BADGE[kindOf(inv)].cls}`}>{KIND_BADGE[kindOf(inv)].label}</Badge>
                      <span className="block text-[11px] font-normal text-slate-400">
                        {describePaymentMethods(inv)}
                        {inv.jobNumber && ` • ${inv.jobNumber}`}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-slate-900">{inv.customerName}</div>
                      <div className="text-xs text-slate-500">{inv.plateNumber}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap text-slate-600">
                      <div>Issued: {inv.date}</div>
                      {bal > 0 && (
                        <div className={`font-medium ${overdue ? 'text-rose-600' : 'text-amber-700'}`}>
                          Due: {inv.dueDate}
                          {overdue && ' (overdue)'}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 font-medium whitespace-nowrap text-slate-900">{formatLKR(inv.totalAmount)}</td>
                    <td className="px-4 py-3.5 font-medium whitespace-nowrap text-emerald-700">{formatLKR(inv.paidAmount)}</td>
                    <td className={`px-4 py-3.5 font-bold whitespace-nowrap ${bal > 0 ? 'text-amber-700' : 'text-slate-400'}`}>{formatLKR(bal)}</td>
                    <td className="px-4 py-3.5">
                      <Badge cls={bal === 0 ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-800'}>
                        {bal === 0 ? 'Paid' : inv.status}
                      </Badge>
                    </td>
                    <td className="space-x-1.5 px-4 py-3.5 text-right whitespace-nowrap">
                      <button onClick={() => setReceipt(inv)} className={btn('secondary', 'sm')}>
                        <Printer className="h-3.5 w-3.5" /> Print
                      </button>
                      {bal > 0 && (
                        <button onClick={() => setPayFor(inv)} className={btn('warning', 'sm')}>
                          Record Payment
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={!!payFor} onClose={() => setPayFor(null)} title={`Record Credit Payment — ${payFor?.invoiceNumber ?? ''}`} size="max-w-md">
        {payFor && <PaymentForm invoice={payFor} onClose={() => setPayFor(null)} />}
      </Modal>

      <InvoicePrintModal invoice={receipt} onClose={() => setReceipt(null)} />
    </>
  );
}

function PaymentForm({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const balance = balanceOf(invoice);
  const [lines, setLines] = useState<PaymentLine[]>([]); // amounts start empty, like the invoice form
  const { pending, run } = useAction();
  const paid = sumPayments(lines);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => recordCreditPayment(invoice.id, { payments: lines.filter((l) => l.amount > 0) }), onClose);
      }}
      className="space-y-4 p-6"
    >
      <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs">
        <span className="font-medium text-amber-900">Remaining Credit Balance:</span>
        <span className="text-base font-bold text-amber-900">{formatLKR(balance)}</span>
      </div>
      <div>
        <label className={labelCls}>Payment</label>
        <PaymentGrid due={balance} lines={lines} onChange={setLines} />
      </div>
      <ModalFooter
        onCancel={onClose}
        submitLabel={`Save Payment${paid > 0 ? ` (${formatLKR(paid)})` : ''}`}
        pending={pending}
        disabled={paid <= 0 || paid > balance}
        variant="success"
      />
    </form>
  );
}
