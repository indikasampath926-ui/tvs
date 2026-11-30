'use client';

import { useState } from 'react';
import { createInvoice } from '@/actions/billing';
import { calcItemsSubtotal, formatLKR, isoDate } from '@/lib/format';
import type { Bike, Customer, JobCard, LineItem, Part, PaymentLine } from '@/lib/types';
import { CustomerBikeSelect, defaultSelection } from './CustomerBikeSelect';
import { LineItemsEditor } from './LineItemsEditor';
import { PaymentLines, sumPayments } from './PaymentLines';
import { Modal, ModalFooter, inputCls, labelCls, useAction } from './ui';

/** POS invoice (free items) or invoice for a job card (items locked to the job). */
type InvoiceModalProps = {
  open: boolean;
  onClose: () => void;
  /** Called after the invoice was saved (e.g. to open the print preview). */
  onCreated?: () => void;
  job?: JobCard | null;
  customers: Customer[];
  bikes: Bike[];
  parts: Part[];
};

export function InvoiceModal({ open, onClose, onCreated, job, customers, bikes, parts }: InvoiceModalProps) {
  if (!open) return null;
  return (
    <Modal open onClose={onClose} title={job ? `Generate Invoice for ${job.jobNumber}` : 'New POS / Credit Invoice'} size="max-w-3xl">
      <InvoiceForm {...{ onClose, onCreated, job, customers, bikes, parts }} />
    </Modal>
  );
}

function InvoiceForm({ onClose, onCreated, job, customers, bikes, parts }: Omit<InvoiceModalProps, 'open'>) {
  const [sel, setSel] = useState(() => defaultSelection(bikes, customers, job?.customerId, job?.bikeId));
  const [items, setItems] = useState<LineItem[]>(job ? job.items : []);
  const [discount, setDiscount] = useState(job?.suggestedDiscount ?? 0);
  // Until the cashier edits the payments, a single Cash line follows the net total.
  const [paymentLines, setPaymentLines] = useState<PaymentLine[] | null>(null);
  const [dueDate, setDueDate] = useState(isoDate(14));
  const { pending, run } = useAction();

  const subtotal = calcItemsSubtotal(items);
  const net = Math.max(0, subtotal - discount);
  const payments = paymentLines ?? [{ method: 'Cash', amount: net }];
  const paid = sumPayments(payments);
  const balance = Math.round((net - paid) * 100) / 100;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(
      () =>
        createInvoice({
          jobCardId: job?.id ?? null,
          customerId: sel.customerId,
          bikeId: sel.bikeId,
          items,
          discount,
          payments: payments.filter((p) => p.amount > 0),
          dueDate,
        }),
      () => {
        onClose();
        onCreated?.();
      },
    );
  };

  return (
    <form onSubmit={submit} className="space-y-4 p-6">
      <CustomerBikeSelect
        customers={customers}
        bikes={bikes}
        customerId={sel.customerId}
        bikeId={sel.bikeId}
        disabled={!!job}
        onChange={(customerId, bikeId) => setSel({ customerId, bikeId })}
      />

      <LineItemsEditor parts={parts} items={items} onChange={setItems} editablePrices showStockAfterItems />
      {job && <p className="-mt-2 text-[11px] text-slate-500">Changes to items here are also saved to {job.jobNumber}.</p>}

      <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-[180px_1fr]">
        <div>
          <label className={labelCls}>Bill Discount (LKR)</label>
          <input type="number" min={0} max={subtotal} value={discount} onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))} className={inputCls} />
          {job?.quoteNumber && job.suggestedDiscount > 0 && <p className="mt-1 text-[11px] text-slate-500">Pre-filled from {job.quoteNumber}</p>}
          <p className="mt-3 text-xs text-slate-500">Net Total</p>
          <p className="text-lg font-bold text-slate-900">{formatLKR(net)}</p>
        </div>
        <div>
          <label className={labelCls}>Payment Methods</label>
          <PaymentLines due={net} lines={payments} onChange={setPaymentLines} />
        </div>
      </div>

      {balance > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-amber-800">Credit Due Date *</label>
            <input required type="date" min={isoDate()} value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={`${inputCls} border-amber-300 bg-amber-50/40`} />
          </div>
          <div className="flex items-end">
            <p className="w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              Credit balance: {formatLKR(balance)}
            </p>
          </div>
        </div>
      )}

      <p className="text-xs text-slate-500">Billed spare parts are deducted from inventory automatically.</p>

      <ModalFooter
        onCancel={onClose}
        submitLabel="Confirm & Issue Invoice"
        pending={pending}
        disabled={items.length === 0 || !sel.bikeId || balance < 0}
        variant="success"
      />
    </form>
  );
}
