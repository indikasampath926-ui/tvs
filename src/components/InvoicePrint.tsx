'use client';

import { Printer } from 'lucide-react';
import { DocItemsTable, TotalRow } from './DocItemsTable';
import { Modal, btn } from './ui';
import { GARAGE } from '@/lib/config';
import { formatLKR } from '@/lib/format';
import { printDocument } from '@/lib/print';
import type { Invoice } from '@/lib/types';

export const invoiceBalance = (i: Invoice) => Math.max(0, Math.round((i.totalAmount - i.paidAmount) * 100) / 100);

/** e.g. "Cash + Card", "Cash + Credit", "Credit". */
export function describePaymentMethods(i: Invoice): string {
  const methods = [...new Set(i.payments.map((p) => p.method))] as string[];
  if (invoiceBalance(i) > 0) methods.push('Credit');
  return methods.length ? methods.join(' + ') : i.paymentMethod;
}

/** Print-preview modal for an invoice; the Print button prints only the document. */
export function InvoicePrintModal({ invoice, onClose }: { invoice: Invoice | null; onClose: () => void }) {
  return (
    <Modal
      open={!!invoice}
      onClose={onClose}
      title={`Invoice ${invoice?.invoiceNumber ?? ''}`}
      size="max-w-2xl"
      actions={
        <button onClick={() => printDocument('A5')} className={btn('primary', 'sm')}>
          <Printer className="h-3.5 w-3.5" /> Print Invoice (A5)
        </button>
      }
    >
      {invoice && <InvoiceDocument inv={invoice} />}
    </Modal>
  );
}

export function InvoiceDocument({ inv }: { inv: Invoice }) {
  const bal = invoiceBalance(inv);
  return (
    // A5 = 148 × 210 mm. The preview uses the same width so what you see is what prints.
    <div id="printable-area" className="invoice-a5 mx-auto w-full max-w-[148mm] space-y-5 px-6 py-6 text-slate-800">
      <div className="flex items-start justify-between border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-xl font-bold text-slate-900">{GARAGE.name}</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {GARAGE.address} • Tel: {GARAGE.phone}
          </p>
        </div>
        <div className="text-right">
          <span className="rounded bg-emerald-50 px-2.5 py-1 text-xs font-bold tracking-wider text-emerald-700 uppercase">Official Invoice</span>
          <p className="mt-1.5 text-sm font-bold text-slate-900">{inv.invoiceNumber}</p>
          <p className="text-xs text-slate-500">Date: {inv.date}</p>
          {inv.jobNumber && <p className="text-xs text-slate-500">Job Card: {inv.jobNumber}</p>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
        <div>
          <span className="text-[10px] font-semibold text-slate-400 uppercase">Billed To</span>
          <p className="mt-0.5 text-sm font-bold text-slate-900">{inv.customerName}</p>
          <p className="text-slate-600">{inv.customerPhone}</p>
        </div>
        <div className="text-right">
          <span className="text-[10px] font-semibold text-slate-400 uppercase">Vehicle & Payment</span>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            {inv.plateNumber} ({inv.makeModel})
          </p>
          <p className="text-slate-600">
            Payment: {describePaymentMethods(inv)} • {bal === 0 ? 'Paid' : inv.status}
          </p>
          {bal > 0 && <p className="font-medium text-amber-700">Due: {inv.dueDate}</p>}
        </div>
      </div>
      <DocItemsTable items={inv.items} />
      <div className="flex justify-end">
        <div className="w-64 space-y-1.5 border-t border-slate-200 pt-3 text-xs">
          <TotalRow label="Subtotal:" value={formatLKR(inv.subtotal)} />
          <TotalRow label="Discount:" value={`- ${formatLKR(inv.discount)}`} />
          <TotalRow label="Net Total:" value={formatLKR(inv.totalAmount)} className="border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900" />
          <TotalRow label="Paid Amount:" value={formatLKR(inv.paidAmount)} className="font-medium text-emerald-700" />
          {bal > 0 && <TotalRow label="Credit Balance Due:" value={formatLKR(bal)} className="font-bold text-amber-700" />}
        </div>
      </div>
      {inv.payments.length > 0 && (
        <div className="border-t border-slate-100 pt-4">
          <h4 className="mb-2 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">Payment History</h4>
          <div className="space-y-1 text-xs">
            {inv.payments.map((p) => (
              <div key={p.id} className="flex justify-between text-slate-600">
                <span>
                  {p.date} • {p.method}
                  {p.note && ` — ${p.note}`}
                </span>
                <span className="font-medium">{formatLKR(p.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-8 pt-8 text-center text-[11px] text-slate-500">
        <div className="border-t border-slate-300 pt-1">Customer Signature</div>
        <div className="border-t border-slate-300 pt-1">Authorized Signature</div>
      </div>
      <p className="text-center text-[11px] text-slate-400">Thank you for servicing with {GARAGE.shortName}!</p>
    </div>
  );
}
