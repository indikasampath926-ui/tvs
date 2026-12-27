'use client';

import { useState } from 'react';
import { createInvoice, updateJobInvoice } from '@/actions/billing';
import { saveJobItems } from '@/actions/jobs';
import { calcItemsSubtotal, formatLKR, isoDate } from '@/lib/format';
import type { Bike, Customer, Invoice, JobCard, LineItem, Part, PaymentLine } from '@/lib/types';
import { CustomerBikeSelect, defaultSelection } from './CustomerBikeSelect';
import { LineItemsEditor } from './LineItemsEditor';
import { PaymentGrid, sumPayments } from './PaymentLines';
import { ServiceTypeSelect } from './ServiceTypeSelect';
import { BillDiscountInput } from './BillDiscountInput';
import { Modal, ModalFooter, btn, inputCls, labelCls, useAction } from './ui';
import { InfoTip } from '@/components/InfoTip';
import { warrantyOptions } from '@/lib/warranty-options';
import type { WarrantyItem } from '@/lib/warranty-stock';

/** POS invoice (free items) or invoice for a job card (items locked to the job). */
type InvoiceModalProps = {
  open: boolean;
  onClose: () => void;
  /** Called after the invoice was saved (e.g. to open the print preview). */
  onCreated?: () => void;
  job?: JobCard | null;
  /** The job card's current invoice, when the job was reopened — the form then updates it instead of issuing a new one. */
  existing?: Invoice | null;
  customers: Customer[];
  bikes: Bike[];
  parts: Part[];
  /** Service type names offered in the "Select next service" dropdown. */
  serviceCategories?: string[];
  /** Replacement Stock parts In Stock — searched with retail stock; picked ones become Rs 0.00 warranty lines. */
  warrantyStock?: WarrantyItem[];
  /** A warranty job card (status Warranty / open claim): scanned items in both pools come from Replacement Stock. */
  warrantyActive?: boolean;
};

export function InvoiceModal({ open, onClose, onCreated, job, existing, customers, bikes, parts, serviceCategories = [], warrantyStock = [], warrantyActive = false }: InvoiceModalProps) {
  if (!open) return null;
  const title = job
    ? existing
      ? `Update Invoice ${existing.invoiceNumber} for ${job.jobNumber}`
      : `Generate Invoice for ${job.jobNumber}`
    : 'New POS / Credit Invoice';
  return (
    <Modal open onClose={onClose} title={title} size="max-w-6xl">
      <InvoiceForm {...{ onClose, onCreated, job, existing, customers, bikes, parts, serviceCategories, warrantyStock, warrantyActive }} />
    </Modal>
  );
}

function InvoiceForm({ onClose, onCreated, job, existing, customers, bikes, parts, serviceCategories = [], warrantyStock = [], warrantyActive = false }: Omit<InvoiceModalProps, 'open'>) {
  const [sel, setSel] = useState(() => defaultSelection(bikes, customers, job?.customerId, job?.bikeId));
  // Warranty lines: the bill's own replacement parts, plus parts received for this job's claim, start on the item list.
  const [warrantySel, setWarrantySel] = useState<number[]>(() => [
    ...(existing?.warrantyParts ?? []).map((p) => p.id),
    ...(job && !existing ? warrantyStock.filter((w) => w.jobCardId === job.id && w.bikeId === job.bikeId).map((w) => w.id) : []),
  ]);
  const warrantyOpts = warrantyOptions(warrantyStock, sel.bikeId || null, existing?.warrantyParts);
  // Only parts of the bike currently chosen are sent.
  const warrantyItemIds = warrantySel.filter((id) => warrantyOpts.some((o) => o.id === id));
  const [items, setItems] = useState<LineItem[]>(job ? job.items : []);
  const [discount, setDiscount] = useState(existing ? Number(existing.discount) : (job?.suggestedDiscount ?? 0));
  // Every amount box (Cash, Card, Bank Transfer, Credit) starts empty; the cashier splits the total across them.
  const [paymentLines, setPaymentLines] = useState<PaymentLine[]>([]);
  const [credit, setCredit] = useState(0);
  const [wantReminder, setWantReminder] = useState(false);
  const [reminderDate, setReminderDate] = useState('');
  const [nextServices, setNextServices] = useState<string[]>([]);
  const [nextServiceKm, setNextServiceKm] = useState(existing?.nextServiceKm ? String(existing.nextServiceKm) : '');
  // Bike's latest odometer reading, as a hint for the next-service km.
  const currentKm = bikes.find((b) => b.id === sel.bikeId)?.mileage ?? 0;
  const { pending, run } = useAction();

  const subtotal = calcItemsSubtotal(items);
  const net = Math.max(0, subtotal - discount);
  // Updating a reopened bill: what the customer already paid is kept; only the rest is split below.
  const alreadyPaid = existing ? Number(existing.paidAmount) : 0;
  const due = Math.round((net - alreadyPaid) * 100) / 100;
  const payments = paymentLines;
  const paid = sumPayments(payments);
  const allocated = due >= 0 && Math.round((paid + credit) * 100) / 100 === Math.max(0, due);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const common = {
      items,
      discount,
      payments: payments.filter((p) => p.amount > 0),
      reminderDate: wantReminder && reminderDate ? reminderDate : undefined,
      reminderServices: wantReminder ? nextServices.join(', ') : undefined,
      nextServiceKm: nextServiceKm || undefined,
      warrantyItemIds,
    };
    if (existing && job) {
      run(
        () => updateJobInvoice({ jobCardId: job.id, ...common }),
        () => {
          onClose();
          onCreated?.();
        },
      );
      return;
    }
    run(
      () =>
        createInvoice({
          jobCardId: job?.id ?? null,
          customerId: sel.customerId,
          bikeId: sel.bikeId,
          items,
          discount,
          payments: payments.filter((p) => p.amount > 0),
          reminderDate: wantReminder && reminderDate ? reminderDate : undefined,
          reminderServices: wantReminder ? nextServices.join(', ') : undefined,
          nextServiceKm: nextServiceKm || undefined,
          warrantyItemIds,
        }),
      () => {
        onClose();
        onCreated?.();
      },
    );
  };

  return (
    <form onSubmit={submit} className="grid grid-cols-1 items-start gap-4 p-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      {/* Left: bike, reminder and the items table (the widest part). Right: discount and payment. */}
      <div className="min-w-0 space-y-3">
        <CustomerBikeSelect
          customers={customers}
          bikes={bikes}
          customerId={sel.customerId}
          bikeId={sel.bikeId}
          disabled={!!job}
          onChange={(customerId, bikeId) => setSel({ customerId, bikeId })}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
          <div>
            {/* Optional: tick to set a date — the 🔔 shows this bike on that day (Service Reminders page lists them all). */}
            <label className="flex w-fit cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={wantReminder}
                onChange={(e) => {
                  setWantReminder(e.target.checked);
                  if (!e.target.checked) {
                    setReminderDate('');
                    setNextServices([]);
                  }
                }}
                className="h-4 w-4 rounded border-slate-300 accent-blue-600"
              />
              Set next service reminder
            </label>
            {/* Next service type(s): picking one also turns the reminder on. */}
            <div className="mt-2">
              <ServiceTypeSelect
                options={serviceCategories}
                selected={nextServices}
                onToggle={(name) => {
                  const next = nextServices.includes(name) ? nextServices.filter((s) => s !== name) : [...nextServices, name];
                  setNextServices(next);
                  if (next.length) setWantReminder(true);
                }}
                placeholder="Select next service"
              />
            </div>
          </div>
          {wantReminder && (
            <div>
              <label className={labelCls}>Next service date</label>
              <input type="date" required min={isoDate()} value={reminderDate} onChange={(e) => setReminderDate(e.target.value)} className={inputCls} />
            </div>
          )}
          <div>
            <label className={labelCls}>Next Service (km)</label>
            {/* Optional: printed on the bill and in the WhatsApp message. */}
            <input
              type="number"
              min={1}
              step={1}
              value={nextServiceKm}
              onChange={(e) => setNextServiceKm(e.target.value)}
              placeholder={currentKm ? `e.g. ${(Math.ceil((currentKm + 2000) / 500) * 500).toLocaleString()}` : 'e.g. 25000'}
              className={inputCls}
            />
            {currentKm > 0 && <p className="mt-0.5 text-[10px] text-slate-400">Current odometer: {currentKm.toLocaleString()} km</p>}
          </div>
        </div>

        <LineItemsEditor
          parts={parts}
          items={items}
          onChange={setItems}
          editablePrices
          showStockAfterItems
          warranty={{
            options: warrantyOpts,
            selected: warrantyItemIds,
            onSelect: (id) => setWarrantySel((s) => (s.includes(id) ? s : [...s, id])),
            onRemove: (id) => setWarrantySel((s) => s.filter((x) => x !== id)),
            prefer: warrantyActive || job?.status === 'Warranty',
          }}
        />
        {job && (
          <p className="-mt-1 flex items-center gap-1 text-[11px] text-slate-500">
            Linked to {job.jobNumber} <InfoTip>Changes to items here are also saved to {job.jobNumber}.</InfoTip>
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-[180px_1fr] lg:sticky lg:top-0 lg:grid-cols-1">
        <div>
          <BillDiscountInput subtotal={subtotal} discount={discount} onChange={setDiscount} labelClassName={labelCls} />
          {job?.quoteNumber && job.suggestedDiscount > 0 && <p className="mt-1 text-[11px] text-slate-500">Pre-filled from {job.quoteNumber}</p>}
          <p className="mt-3 text-xs text-slate-500">Net Total</p>
          <p className="text-lg font-bold text-slate-900">{formatLKR(net)}</p>
          {existing && (
            <>
              <p className="mt-2 text-xs text-slate-500">Already paid</p>
              <p className="text-sm font-semibold text-emerald-700">{formatLKR(alreadyPaid)}</p>
              <p className="mt-2 text-xs text-slate-500">Balance to settle</p>
              <p className={`text-sm font-bold ${due < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{formatLKR(due)}</p>
            </>
          )}
        </div>
        <div>
          <label className={labelCls}>{existing ? 'Payment for the balance' : 'Payment'}</label>
          {due < 0 && (
            <p className="mb-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              The new total is less than what was already paid ({formatLKR(alreadyPaid)}). Add items or reduce the discount.
            </p>
          )}
          <PaymentGrid due={Math.max(0, due)} lines={payments} onChange={setPaymentLines} credit={credit} onCreditChange={setCredit} />
        </div>
      </div>

      <div className="lg:col-span-2">
        <ModalFooter
          onCancel={onClose}
          submitLabel={existing ? `Confirm & Update ${existing.invoiceNumber}` : 'Confirm & Issue Invoice'}
          pending={pending}
          disabled={(items.length === 0 && warrantyItemIds.length === 0) || !sel.bikeId || !allocated}
          variant="success"
          extra={
            job && (
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => saveJobItems(job.id, items), onClose)}
                title={`Save these items to ${job.jobNumber} without issuing the invoice`}
                className={btn('primary')}
              >
                Save
              </button>
            )
          }
        />
      </div>
    </form>
  );
}
