'use client';

import { useMemo, useState } from 'react';
import { Plus, Printer, Search } from 'lucide-react';
import { recordCreditPayment } from '@/actions/billing';
import { InvoiceModal } from '@/components/InvoiceModal';
import { InvoicePrintModal, describePaymentMethods, invoiceBalance as balanceOf } from '@/components/InvoicePrint';
import { PaymentLines, sumPayments } from '@/components/PaymentLines';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, formToObject, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { formatLKR, isoDate } from '@/lib/format';
import type { Bike, Customer, Invoice, Part, PaymentLine } from '@/lib/types';

type Props = { invoices: Invoice[]; customers: Customer[]; bikes: Bike[]; parts: Part[]; initialTab: 'all' | 'credit' };


export function BillingView({ invoices, customers, bikes, parts, initialTab }: Props) {
  const [tab, setTab] = useState(initialTab);
  const [q, setQ] = useState('');
  const [posOpen, setPosOpen] = useState(false);
  const [receipt, setReceipt] = useState<Invoice | null>(null);
  const [payFor, setPayFor] = useState<Invoice | null>(null);

  const credit = invoices.filter((i) => balanceOf(i) > 0);
  const totals = {
    billed: invoices.reduce((s, i) => s + i.totalAmount, 0),
    collected: invoices.reduce((s, i) => s + i.paidAmount, 0),
    outstanding: credit.reduce((s, i) => s + balanceOf(i), 0),
  };

  const shown = useMemo(() => {
    const list = tab === 'credit' ? credit : invoices;
    const s = q.trim().toLowerCase();
    return s ? list.filter((i) => [i.invoiceNumber, i.customerName, i.plateNumber, i.customerPhone].some((v) => v.toLowerCase().includes(s))) : list;
  }, [tab, q, invoices, credit]);

  return (
    <>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className={`${cardCls} p-4`}>
          <span className="text-xs font-medium text-slate-500">Total Billed Revenue</span>
          <p className="mt-1 text-2xl font-bold text-slate-900">{formatLKR(totals.billed)}</p>
        </div>
        <div className={`${cardCls} p-4`}>
          <span className="text-xs font-medium text-slate-500">Total Cash/Card Collected</span>
          <p className="mt-1 text-2xl font-bold text-emerald-600">{formatLKR(totals.collected)}</p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 shadow-2xs">
          <span className="text-xs font-semibold text-amber-800">Outstanding Credit Receivables</span>
          <p className="mt-1 text-2xl font-bold text-amber-900">{formatLKR(totals.outstanding)}</p>
        </div>
      </div>

      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center`}>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setTab('all')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${tab === 'all' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
          >
            All Invoices ({invoices.length})
          </button>
          <button
            onClick={() => setTab('credit')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${tab === 'credit' ? 'bg-amber-600 text-white' : 'bg-amber-50 text-amber-800 hover:bg-amber-100'}`}
          >
            Credit Bills Ledger ({credit.length})
          </button>
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Invoice #, customer, plate…" className={`${inputCls} w-56 py-1.5 pl-8 text-xs`} />
          </div>
        </div>
        <button onClick={() => setPosOpen(true)} className={`${btn('primary')} self-start lg:self-auto`}>
          <Plus className="h-4 w-4" /> New POS / Credit Invoice
        </button>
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
              {shown.length === 0 && <EmptyRow colSpan={8}>{tab === 'credit' ? 'No outstanding credit bills. 🎉' : 'No invoices found.'}</EmptyRow>}
              {shown.map((inv) => {
                const bal = balanceOf(inv);
                const overdue = bal > 0 && inv.dueDate < isoDate();
                return (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5 font-semibold whitespace-nowrap text-slate-900">
                      {inv.invoiceNumber}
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

      <InvoiceModal open={posOpen} onClose={() => setPosOpen(false)} customers={customers} bikes={bikes} parts={parts} />

      <Modal open={!!payFor} onClose={() => setPayFor(null)} title={`Record Credit Payment — ${payFor?.invoiceNumber ?? ''}`} size="max-w-md">
        {payFor && <PaymentForm invoice={payFor} onClose={() => setPayFor(null)} />}
      </Modal>

      <InvoicePrintModal invoice={receipt} onClose={() => setReceipt(null)} />
    </>
  );
}

function PaymentForm({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const balance = balanceOf(invoice);
  const [lines, setLines] = useState<PaymentLine[]>([{ method: 'Cash', amount: balance }]);
  const [note, setNote] = useState('');
  const { pending, run } = useAction();
  const paid = sumPayments(lines);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => recordCreditPayment(invoice.id, { payments: lines.filter((l) => l.amount > 0), note }), onClose);
      }}
      className="space-y-4 p-6"
    >
      <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs">
        <span className="font-medium text-amber-900">Remaining Credit Balance:</span>
        <span className="text-base font-bold text-amber-900">{formatLKR(balance)}</span>
      </div>
      <div>
        <label className={labelCls}>Payment Methods *</label>
        <PaymentLines due={balance} lines={lines} onChange={setLines} allowCredit={false} />
      </div>
      <div>
        <label className={labelCls}>Reference / Note</label>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Partial settlement, card slip #1234" className={inputCls} />
      </div>
      <ModalFooter onCancel={onClose} submitLabel={`Save Payment${paid > 0 ? ` (${formatLKR(paid)})` : ''}`} pending={pending} disabled={paid <= 0 || paid > balance} variant="success" />
    </form>
  );
}
