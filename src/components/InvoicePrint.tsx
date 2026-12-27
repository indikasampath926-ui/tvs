'use client';

import { useState } from 'react';
import { Printer, Wallet } from 'lucide-react';
import { InvoicePaymentsModal } from './InvoicePayments';
import { DocItemsTable, TotalRow } from './DocItemsTable';
import { Modal, btn } from './ui';
import { WhatsAppShareButton, paidByMethod } from './WhatsAppShare';
import { BusinessLogo, useBusiness } from '@/components/BusinessProfile';
import { businessContactLine, type BusinessProfile } from '@/lib/business';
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
  // Payment history for this invoice (by id, so it never reopens on another invoice).
  const [paymentsFor, setPaymentsFor] = useState<number | null>(null);
  return (
    <>
      <Modal
        open={!!invoice}
        onClose={onClose}
        title={`Invoice ${invoice?.invoiceNumber ?? ''}`}
        size="max-w-2xl"
        actions={
          <>
            {invoice && invoice.payments.length > 0 && (
              <button onClick={() => setPaymentsFor(invoice.id)} className={btn('secondary', 'sm')} title="Payments taken on this invoice (reverse a payment)">
                <Wallet className="h-3.5 w-3.5" /> Payments ({invoice.payments.length})
              </button>
            )}
            {invoice && <WhatsAppShareButton invoice={invoice} />}
            <button onClick={() => printDocument('A5', onClose)} className={btn('primary', 'sm')}>
              <Printer className="h-3.5 w-3.5" /> Print Invoice (A5)
            </button>
          </>
        }
      >
        {invoice && <InvoiceDocument inv={invoice} />}
      </Modal>
      {invoice && paymentsFor === invoice.id && <InvoicePaymentsModal key={invoice.id} invoice={invoice} open onClose={() => setPaymentsFor(null)} />}
    </>
  );
}

/** printable=false: shown in a list (several on one sheet), so it doesn't take the print area's id. */
export function InvoiceDocument({ inv, printable = true }: { inv: Invoice; printable?: boolean }) {
  const biz = useBusiness();
  return (
    // A5 = 148 × 210 mm. The preview uses the same width so what you see is what prints.
    <div id={printable ? 'printable-area' : undefined} className="invoice-a5 mx-auto w-full max-w-[148mm] space-y-5 px-6 py-6 text-slate-800">
      <div className="flex items-start justify-between border-b border-slate-200 pb-5">
        <div className="flex items-start gap-3">
          <BusinessLogo biz={biz} />
          <div>
            <h2 className="text-xl font-bold text-slate-900">{biz.name}</h2>
            <p className="mt-0.5 text-xs text-slate-500">{businessContactLine(biz)}</p>
          </div>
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
        {inv.plateNumber ? (
          <div className="text-right">
            <span className="text-[10px] font-semibold text-slate-400 uppercase">Vehicle</span>
            <p className="mt-0.5 text-sm font-bold text-slate-900">
              {inv.plateNumber} ({inv.makeModel})
            </p>
            {inv.nextServiceKm && <p className="text-xs font-semibold text-blue-700">Next service at {inv.nextServiceKm.toLocaleString()} km</p>}
          </div>
        ) : (
          <div className="text-right">
            <span className="text-[10px] font-semibold text-slate-400 uppercase">Sale</span>
            <p className="mt-0.5 text-sm font-bold text-slate-900">Spare Parts</p>
          </div>
        )}
      </div>
      <DocItemsTable items={inv.items} warrantyParts={inv.warrantyParts ?? []} />
      <div className="flex justify-end">
        <div className="w-64 space-y-1.5 border-t border-slate-200 pt-3 text-xs">
          <TotalRow label="Subtotal:" value={formatLKR(inv.subtotal)} />
          <TotalRow label="Discount:" value={`- ${formatLKR(inv.discount)}`} />
          <TotalRow label="Net Total:" value={formatLKR(inv.totalAmount)} className="border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900" />
          {/* How it was paid: one line per method (Cash, Card, Bank Transfer), then any balance left on credit. */}
          <div className="space-y-1 border-t border-dashed border-slate-200 pt-1.5">
            <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">Payment</p>
            {paidByMethod(inv).map(([method, amount]) => (
              <TotalRow key={method} label={`${method}:`} value={formatLKR(amount)} className="text-slate-700" />
            ))}
            {invoiceBalance(inv) > 0 && <TotalRow label="Balance (Credit):" value={formatLKR(invoiceBalance(inv))} className="font-semibold text-amber-700" />}
            {inv.payments.length === 0 && invoiceBalance(inv) === 0 && <TotalRow label={`${inv.paymentMethod}:`} value={formatLKR(inv.totalAmount)} />}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-8 pt-8 text-center text-[11px] text-slate-500">
        <div className="border-t border-slate-300 pt-1">Customer Signature</div>
        <div className="border-t border-slate-300 pt-1">Authorized Signature</div>
      </div>
      {inv.cashierName && <p className="text-center text-[11px] text-slate-500">Cashier: {inv.cashierName}</p>}
      <p className="text-center text-[11px] text-slate-400">Thank you for servicing with {biz.name}!</p>
    </div>
  );
}
