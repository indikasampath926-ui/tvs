'use client';

import { useState } from 'react';
import { Eye, FilePlus, Printer } from 'lucide-react';
import { convertQuotationToJob, createQuotation, rejectQuotation } from '@/actions/quotations';
import { CustomerBikeSelect, defaultSelection } from '@/components/CustomerBikeSelect';
import { DocItemsTable, TotalRow } from '@/components/DocItemsTable';
import { LineItemsEditor } from '@/components/LineItemsEditor';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { GARAGE } from '@/lib/config';
import { calcItemsSubtotal, formatLKR, isoDate } from '@/lib/format';
import type { Bike, Customer, LineItem, Part, Quotation, Staff } from '@/lib/types';

const STATUS_CLS: Record<Quotation['status'], string> = {
  Pending: 'bg-amber-50 text-amber-700 border-amber-200',
  Converted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
};

type Props = { quotations: Quotation[]; customers: Customer[]; bikes: Bike[]; parts: Part[]; staff: Staff[] };

export function QuotationsView({ quotations, customers, bikes, parts, staff }: Props) {
  const [createOpen, setCreateOpen] = useState(false);
  const [preview, setPreview] = useState<Quotation | null>(null);
  const [convert, setConvert] = useState<Quotation | null>(null);
  const { pending, run } = useAction();

  return (
    <>
      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center`}>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Repair Estimates & Customer Quotations</h2>
          <p className="text-xs text-slate-500">Prepare itemized repair quotes and convert approved quotes to Job Cards in one click</p>
        </div>
        <button onClick={() => setCreateOpen(true)} className={`${btn('primary')} shrink-0 self-start sm:self-auto`}>
          <FilePlus className="h-4 w-4" /> Create Quotation
        </button>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Quote #</th>
                <th className="px-4 py-3">Customer & Bike</th>
                <th className="px-4 py-3">Date / Valid Until</th>
                <th className="px-4 py-3">Net Estimate</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Workflow Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {quotations.length === 0 && <EmptyRow colSpan={6}>No quotations yet.</EmptyRow>}
              {quotations.map((q) => {
                const net = Math.max(0, calcItemsSubtotal(q.items) - q.discount);
                const expired = q.status === 'Pending' && q.validUntil < isoDate();
                return (
                  <tr key={q.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5 font-semibold whitespace-nowrap text-slate-900">{q.quoteNumber}</td>
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-slate-900">{q.customerName}</div>
                      <div className="text-xs text-slate-500">
                        {q.plateNumber} • {q.makeModel}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap text-slate-600">
                      <div>Issued: {q.date}</div>
                      <div className={expired ? 'font-medium text-rose-600' : 'text-slate-400'}>
                        Valid: {q.validUntil}
                        {expired && ' (expired)'}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-bold whitespace-nowrap text-slate-900">{formatLKR(net)}</td>
                    <td className="px-4 py-3.5">
                      <Badge cls={STATUS_CLS[q.status]}>{q.status}</Badge>
                    </td>
                    <td className="space-x-1.5 px-4 py-3.5 text-right whitespace-nowrap">
                      <button onClick={() => setPreview(q)} className={btn('secondary', 'sm')}>
                        Preview / Print
                      </button>
                      {q.status === 'Pending' && (
                        <>
                          <button disabled={pending} onClick={() => run(() => rejectQuotation(q.id))} className={btn('secondary', 'sm')}>
                            Reject
                          </button>
                          <button onClick={() => setConvert(q)} className={btn('primary', 'sm')}>
                            → Convert to Job Card
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Repair Quotation" size="max-w-3xl">
        <CreateQuotationForm customers={customers} bikes={bikes} parts={parts} onClose={() => setCreateOpen(false)} />
      </Modal>

      <Modal
        open={!!preview}
        onClose={() => setPreview(null)}
        title="Document Print Preview"
        size="max-w-3xl"
        actions={
          <button onClick={() => window.print()} className={btn('primary', 'sm')}>
            <Printer className="h-3.5 w-3.5" /> Print Quotation
          </button>
        }
      >
        {preview && <QuotationDocument q={preview} />}
      </Modal>

      <Modal open={!!convert} onClose={() => setConvert(null)} title={`Convert ${convert?.quoteNumber ?? ''} to Job Card`} size="max-w-md">
        {convert && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const mechanicId = Number(new FormData(e.currentTarget).get('mechanicId'));
              run(() => convertQuotationToJob(convert.id, mechanicId), () => setConvert(null));
            }}
            className="space-y-4 p-6"
          >
            <p className="text-xs text-slate-600">
              All {convert.items.length} quoted items will be copied to a new job card for <strong>{convert.plateNumber}</strong>. The quotation discount of{' '}
              {formatLKR(convert.discount)} will be pre-filled when you invoice the job.
            </p>
            <div>
              <label className={labelCls}>Assign Mechanic *</label>
              <select name="mechanicId" required className={inputCls}>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.role})
                  </option>
                ))}
              </select>
            </div>
            <ModalFooter onCancel={() => setConvert(null)} submitLabel="Create Job Card" pending={pending} />
          </form>
        )}
      </Modal>
    </>
  );
}

type WalkIn = { name: string; phone: string; plate: string; model: string };

function CreateQuotationForm({ customers, bikes, parts, onClose }: { customers: Customer[]; bikes: Bike[]; parts: Part[]; onClose: () => void }) {
  const [sel, setSel] = useState(() => defaultSelection(bikes, customers));
  const [items, setItems] = useState<LineItem[]>([]);
  const [discount, setDiscount] = useState(0);
  const [validDays, setValidDays] = useState(7);
  const [notes, setNotes] = useState('');
  // Unregistered customer: draft only — never saved.
  const [walkInMode, setWalkInMode] = useState(customers.length === 0);
  const [walkIn, setWalkIn] = useState<WalkIn>({ name: '', phone: '', plate: '', model: '' });
  const [previewing, setPreviewing] = useState(false);
  const { pending, run } = useAction();
  const subtotal = calcItemsSubtotal(items);

  const customer = customers.find((c) => c.id === sel.customerId);
  const bike = bikes.find((b) => b.id === sel.bikeId);
  const canPreview = items.length > 0 && (walkInMode ? !!walkIn.name.trim() : !!sel.bikeId);
  const canSave = !walkInMode && items.length > 0 && !!sel.bikeId;
  const save = () => run(() => createQuotation({ customerId: sel.customerId, bikeId: sel.bikeId, items, discount, validDays, notes }), onClose);

  /** A quotation built from the form only — nothing is written to the database. */
  const draft: Quotation = {
    id: 0,
    quoteNumber: 'DRAFT',
    customerId: walkInMode ? 0 : sel.customerId,
    bikeId: walkInMode ? 0 : sel.bikeId,
    date: isoDate(),
    validUntil: isoDate(Math.max(1, validDays || 7)),
    discount,
    status: 'Pending',
    notes: notes.trim() || null,
    customerName: walkInMode ? walkIn.name.trim() : (customer?.name ?? ''),
    customerPhone: walkInMode ? walkIn.phone.trim() : (customer?.phone ?? ''),
    customerAddress: walkInMode ? null : (customer?.address ?? null),
    plateNumber: walkInMode ? walkIn.plate.trim().toUpperCase() || '—' : (bike?.plateNumber ?? ''),
    makeModel: walkInMode ? walkIn.model.trim() : (bike?.makeModel ?? ''),
    items,
  };

  if (previewing) {
    return (
      <div>
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-6 py-3">
          <p className="text-xs font-medium text-amber-900">Draft preview — not saved. Print or “Save as PDF” to share with the customer.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setPreviewing(false)} className={btn('secondary', 'sm')}>
              ← Back to edit
            </button>
            <button type="button" onClick={() => window.print()} className={btn('primary', 'sm')}>
              <Printer className="h-3.5 w-3.5" /> Print / Save PDF
            </button>
            {canSave && (
              <button type="button" disabled={pending} onClick={save} className={btn('success', 'sm')}>
                {pending ? 'Saving…' : 'Save Quotation'}
              </button>
            )}
          </div>
        </div>
        <QuotationDocument q={draft} isDraft />
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) save();
      }}
      className="space-y-4 p-6"
    >
      <label className="flex w-fit cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
        <input type="checkbox" checked={walkInMode} onChange={(e) => setWalkInMode(e.target.checked)} />
        Customer not registered yet (draft only — not saved)
      </label>

      {walkInMode ? (
        <div className="grid grid-cols-1 gap-3 rounded-lg border border-amber-200 bg-amber-50/40 p-3 sm:grid-cols-2">
          <div>
            <label className={labelCls}>Customer Name *</label>
            <input value={walkIn.name} onChange={(e) => setWalkIn({ ...walkIn, name: e.target.value })} placeholder="e.g. Ajith Kumara" className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Phone</label>
            <input value={walkIn.phone} onChange={(e) => setWalkIn({ ...walkIn, phone: e.target.value })} placeholder="Optional" className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Bike Plate No</label>
            <input value={walkIn.plate} onChange={(e) => setWalkIn({ ...walkIn, plate: e.target.value })} placeholder="Optional" className={`${inputCls} uppercase`} />
          </div>
          <div>
            <label className={labelCls}>Make &amp; Model</label>
            <input value={walkIn.model} onChange={(e) => setWalkIn({ ...walkIn, model: e.target.value })} placeholder="e.g. Honda Dio" className={inputCls} />
          </div>
        </div>
      ) : (
        <CustomerBikeSelect customers={customers} bikes={bikes} customerId={sel.customerId} bikeId={sel.bikeId} onChange={(customerId, bikeId) => setSel({ customerId, bikeId })} />
      )}

      <LineItemsEditor parts={parts} items={items} onChange={setItems} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className={labelCls}>Discount (LKR)</label>
          <input type="number" min={0} max={subtotal} value={discount} onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Valid For (days)</label>
          <input type="number" min={1} value={validDays} onChange={(e) => setValidDays(Math.max(1, Number(e.target.value) || 1))} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Estimate Notes</label>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Subject to internal inspection." className={inputCls} />
        </div>
      </div>
      <div className="text-right text-sm font-bold text-slate-900">Estimated Total: {formatLKR(Math.max(0, subtotal - discount))}</div>

      <div className="flex flex-col-reverse justify-between gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:items-center">
        <p className="text-xs text-slate-500">
          {walkInMode ? 'Drafts for unregistered customers can be printed or shared, but not saved.' : 'Preview Draft shows the quotation without saving it.'}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn('secondary')}>
            Cancel
          </button>
          <button type="button" disabled={!canPreview} onClick={() => setPreviewing(true)} className={btn('dark')}>
            <Eye className="h-4 w-4" /> Preview Draft
          </button>
          {!walkInMode && (
            <button type="submit" disabled={!canSave || pending} className={btn('primary')}>
              {pending ? 'Saving…' : 'Save Quotation'}
            </button>
          )}
        </div>
      </div>
    </form>
  );
}

function QuotationDocument({ q, isDraft = false }: { q: Quotation; isDraft?: boolean }) {
  const subtotal = calcItemsSubtotal(q.items);
  return (
    <div id="printable-area" className="relative space-y-6 overflow-hidden p-8 text-slate-800">
      {isDraft && (
        <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="-rotate-30 text-8xl font-black tracking-widest text-slate-200/70 select-none">DRAFT</span>
        </div>
      )}
      <div className="relative flex items-start justify-between border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-xl font-bold text-slate-900">{GARAGE.name}</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {GARAGE.address} • Tel: {GARAGE.phone}
          </p>
        </div>
        <div className="text-right">
          <span className="rounded bg-blue-50 px-2.5 py-1 text-xs font-bold tracking-wider text-blue-700 uppercase">
            {isDraft ? 'Draft Estimate' : 'Repair Quotation'}
          </span>
          <p className="mt-1.5 text-sm font-bold text-slate-900">{isDraft ? 'Not yet confirmed' : q.quoteNumber}</p>
          <p className="text-xs text-slate-500">Date: {q.date}</p>
        </div>
      </div>
      <div className="relative grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50/80 p-4 text-xs">
        <div>
          <span className="text-[10px] font-semibold text-slate-400 uppercase">Prepared For</span>
          <p className="mt-0.5 text-sm font-bold text-slate-900">{q.customerName}</p>
          <p className="text-slate-600">{q.customerPhone}</p>
          <p className="text-slate-500">{q.customerAddress}</p>
        </div>
        <div className="text-right">
          <span className="text-[10px] font-semibold text-slate-400 uppercase">Motorcycle Details</span>
          <p className="mt-0.5 text-sm font-bold text-slate-900">{q.plateNumber}</p>
          <p className="text-slate-600">{q.makeModel}</p>
          <p className="text-slate-500">Valid Until: {q.validUntil}</p>
        </div>
      </div>
      <div className="relative">
        <DocItemsTable items={q.items} />
      </div>
      <div className="relative flex justify-end">
        <div className="w-64 space-y-1.5 border-t border-slate-200 pt-3 text-xs">
          <TotalRow label="Subtotal:" value={formatLKR(subtotal)} />
          <TotalRow label="Discount:" value={`- ${formatLKR(q.discount)}`} />
          <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900">
            <span>Estimated Total:</span>
            <span>{formatLKR(Math.max(0, subtotal - q.discount))}</span>
          </div>
        </div>
      </div>
      {q.notes && (
        <p className="relative border-t border-slate-100 pt-4 text-xs text-slate-500">
          <strong>Notes:</strong> {q.notes}
        </p>
      )}
      {isDraft && (
        <p className="relative text-center text-[11px] text-slate-400">
          This is a draft estimate for discussion only. Prices are valid until {q.validUntil} and subject to inspection.
        </p>
      )}
    </div>
  );
}

