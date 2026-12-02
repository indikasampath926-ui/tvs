'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { FilePlus, Search, Trash2 } from 'lucide-react';
import { createPurchaseInvoice, setPurchaseStatus } from '@/actions/purchases';
import { PartPicker } from '@/components/PartPicker';
import { PayStatusSelect } from '@/components/PayStatusSelect';
import { SearchSelect } from '@/components/SearchSelect';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { formatLKR, isoDate } from '@/lib/format';
import { PAY_STATUSES, type Part, type PayStatus, type PurchaseInvoice, type PurchasePayType, type Supplier } from '@/lib/types';

const TYPE_CLS: Record<PurchasePayType, string> = {
  Cash: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Credit: 'border-amber-200 bg-amber-50 text-amber-800',
  Cheque: 'border-blue-200 bg-blue-50 text-blue-700',
};

export function PurchasesView({ purchases, suppliers, parts }: { purchases: PurchaseInvoice[]; suppliers: Supplier[]; parts: Part[] }) {
  const [q, setQ] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const { pending, run } = useAction();

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return purchases;
    return purchases.filter(
      (p) =>
        [p.supplierName, p.billNo ?? '', p.chequeNo ?? '', p.paymentType, p.status].some((v) => v.toLowerCase().includes(s)) ||
        p.items.some((i) => i.name.toLowerCase().includes(s)),
    );
  }, [purchases, q]);

  const outstanding = purchases.filter((p) => p.paymentType !== 'Cash' && p.status !== 'Done').reduce((s, p) => s + p.total, 0);

  return (
    <>
      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center`}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Supplier, bill no, cheque, part…" className={`${inputCls} w-64 py-1.5 pl-8 text-xs`} />
          </div>
          <span className="text-xs text-slate-500">
            Unpaid credit / cheques: <strong className="text-amber-700">{formatLKR(outstanding)}</strong>
          </span>
        </div>
        <button onClick={() => setAddOpen(true)} className={`${btn('primary')} self-start sm:self-auto`}>
          <FilePlus className="h-4 w-4" /> Add Supplier Invoice
        </button>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Supplier / Bill</th>
                <th className="px-4 py-3">Parts</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {shown.length === 0 && <EmptyRow colSpan={6}>{q ? 'No supplier invoices match your search.' : 'No supplier invoices yet — click “Add Supplier Invoice”.'}</EmptyRow>}
              {shown.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-600">{p.billDate}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{p.supplierName}</div>
                    {p.billNo && <div className="text-xs text-slate-500">Bill #{p.billNo}</div>}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {p.items.slice(0, 2).map((i, k) => (
                      <div key={k}>
                        {i.qty} × {i.name} @ {formatLKR(i.unitCost)}
                      </div>
                    ))}
                    {p.items.length > 2 && <div className="text-slate-400">+ {p.items.length - 2} more</div>}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold whitespace-nowrap text-slate-900">{formatLKR(p.total)}</td>
                  <td className="px-4 py-3 text-xs">
                    <Badge cls={TYPE_CLS[p.paymentType]}>{p.paymentType}</Badge>
                    {p.paymentType === 'Cheque' && (
                      <div className="mt-1 text-slate-600">
                        #{p.chequeNo}
                        {p.chequeBank && ` • ${p.chequeBank}`}
                        <div className="text-slate-400">Cheque date {p.dueDate}</div>
                      </div>
                    )}
                    {p.paymentType === 'Credit' && p.dueDate && <div className="mt-1 text-slate-400">Due {p.dueDate}</div>}
                  </td>
                  <td className="px-4 py-3">
                    {p.paymentType === 'Cash' ? (
                      <Badge cls="border-emerald-200 bg-emerald-50 text-emerald-700">Paid</Badge>
                    ) : (
                      <>
                        <PayStatusSelect value={p.status} disabled={pending} onChange={(s) => run(() => setPurchaseStatus(p.id, s))} />
                        {p.paidDate && <div className="mt-1 text-[11px] text-slate-400">Paid {p.paidDate}</div>}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Supplier Invoice" size="max-w-3xl">
        {addOpen && <PurchaseForm suppliers={suppliers} parts={parts} onClose={() => setAddOpen(false)} />}
      </Modal>
    </>
  );
}

type Line = { partId: number; name: string; sku: string; qty: number; unitCost: number };

function PurchaseForm({ suppliers, parts, onClose }: { suppliers: Supplier[]; parts: Part[]; onClose: () => void }) {
  const [supplierId, setSupplierId] = useState(0);
  const [billNo, setBillNo] = useState('');
  const [billDate, setBillDate] = useState(isoDate());
  const [lines, setLines] = useState<Line[]>([]);
  const [pick, setPick] = useState<Part | null>(null);
  const [qty, setQty] = useState('1');
  const [cost, setCost] = useState('');
  const [payType, setPayType] = useState<PurchasePayType>('Cash');
  const [dueDate, setDueDate] = useState('');
  const [chequeNo, setChequeNo] = useState('');
  const [chequeBank, setChequeBank] = useState('');
  const [status, setStatus] = useState<PayStatus>('Pending');
  const [note, setNote] = useState('');
  const { pending, run } = useAction();

  const supplierOptions = useMemo(() => suppliers.map((s) => ({ value: s.id, label: s.name, hint: s.phone ?? undefined })), [suppliers]);
  const total = lines.reduce((s, l) => s + l.qty * l.unitCost, 0);

  const addLine = () => {
    const q = Number(qty);
    const c = Number(cost);
    if (!pick || !(q >= 1) || !(c >= 0) || cost === '') return;
    setLines((ls) => {
      const i = ls.findIndex((l) => l.partId === pick.id);
      if (i >= 0) return ls.map((l, k) => (k === i ? { ...l, qty: l.qty + q, unitCost: c } : l));
      return [...ls, { partId: pick.id, name: pick.name, sku: pick.sku, qty: q, unitCost: c }];
    });
    setPick(null);
    setQty('1');
    setCost('');
  };
  const update = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  if (suppliers.length === 0) {
    return (
      <div className="space-y-3 p-6 text-sm text-slate-600">
        <p>No suppliers yet. Add your suppliers first.</p>
        <Link href="/settings/suppliers" className={btn('primary')}>
          Go to Settings → Suppliers
        </Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            createPurchaseInvoice({
              supplierId,
              billNo,
              billDate,
              items: lines.map(({ partId, qty, unitCost }) => ({ partId, qty, unitCost })),
              paymentType: payType,
              dueDate: payType === 'Cash' ? undefined : dueDate || undefined,
              chequeNo: payType === 'Cheque' ? chequeNo : undefined,
              chequeBank: payType === 'Cheque' ? chequeBank : undefined,
              status: payType === 'Cash' ? 'Done' : status,
              note,
            }),
          onClose,
        );
      }}
      className="space-y-4 p-6"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_160px_160px]">
        <div>
          <label className={labelCls}>Supplier *</label>
          <SearchSelect options={supplierOptions} value={supplierId} onChange={setSupplierId} placeholder="Select supplier" emptyText="No supplier with that name" />
        </div>
        <div>
          <label className={labelCls}>Supplier Bill No</label>
          <input value={billNo} onChange={(e) => setBillNo(e.target.value)} maxLength={50} placeholder="Optional" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Bill Date *</label>
          <input type="date" required max={isoDate()} value={billDate} onChange={(e) => setBillDate(e.target.value)} className={inputCls} />
        </div>
      </div>

      <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <span className="block text-xs font-semibold text-slate-700">Spare parts received</span>
        <div className="flex flex-wrap gap-2 sm:flex-nowrap">
          <PartPicker
            parts={parts}
            value={pick?.id ?? null}
            onChange={(p) => {
              setPick(p);
              if (p) setCost(String(p.costPrice));
            }}
            className="min-w-0 flex-1"
          />
          <input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} title="Quantity" placeholder="Qty" className={`${inputCls} w-20 py-1.5 text-xs`} />
          <input type="number" min={0} step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} title="Unit cost (LKR)" placeholder="Unit cost" className={`${inputCls} w-28 py-1.5 text-xs`} />
          <button type="button" onClick={addLine} disabled={!pick || cost === ''} className="shrink-0 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50">
            + Add
          </button>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="text-slate-500">
            <tr>
              <th className="py-1.5">Part</th>
              <th className="w-20 py-1.5">Qty</th>
              <th className="w-28 py-1.5 text-right">Unit Cost</th>
              <th className="w-28 py-1.5 text-right">Amount</th>
              <th className="w-6" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {lines.length === 0 && (
              <tr>
                <td colSpan={5} className="py-4 text-center text-slate-400">
                  No parts yet — pick a part, quantity and cost above.
                </td>
              </tr>
            )}
            {lines.map((l, i) => (
              <tr key={l.partId}>
                <td className="py-1.5 text-slate-800">
                  {l.name} <span className="font-mono text-[10px] text-slate-400">{l.sku}</span>
                </td>
                <td className="py-1">
                  <input type="number" min={1} value={l.qty} onChange={(e) => update(i, { qty: Math.max(1, Number(e.target.value) || 1) })} className={`${inputCls} w-16 py-1 text-xs`} />
                </td>
                <td className="py-1 text-right">
                  <input type="number" min={0} step="0.01" value={l.unitCost} onChange={(e) => update(i, { unitCost: Math.max(0, Number(e.target.value) || 0) })} className={`${inputCls} w-24 py-1 text-right text-xs`} />
                </td>
                <td className="py-1.5 text-right font-semibold">{formatLKR(l.qty * l.unitCost)}</td>
                <td className="py-1.5 text-right">
                  <button type="button" onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))} className="text-rose-500 hover:text-rose-700">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          {lines.length > 0 && (
            <tfoot>
              <tr className="border-t border-slate-300">
                <td colSpan={3} className="py-2 text-right font-semibold text-slate-600">
                  Total
                </td>
                <td className="py-2 text-right text-sm font-bold text-slate-900">{formatLKR(total)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="space-y-3 rounded-lg border border-slate-200 p-3">
        <span className="block text-xs font-semibold text-slate-700">Payment</span>
        <div className="flex flex-wrap gap-2">
          {(['Cash', 'Credit', 'Cheque'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setPayType(t)}
              className={`rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors ${payType === t ? TYPE_CLS[t] + ' ring-2 ring-offset-1 ring-current/20' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
            >
              {t === 'Cash' ? 'Cash (paid now)' : t}
            </button>
          ))}
        </div>
        {payType === 'Credit' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Credit Due Date</label>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Status</label>
              <StatusPicker value={status} onChange={setStatus} />
            </div>
          </div>
        )}
        {payType === 'Cheque' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Cheque No *</label>
              <input required value={chequeNo} onChange={(e) => setChequeNo(e.target.value)} maxLength={50} placeholder="e.g. 004512" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Bank</label>
              <input value={chequeBank} onChange={(e) => setChequeBank(e.target.value)} maxLength={80} placeholder="e.g. Commercial Bank" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Cheque Date *</label>
              <input type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Status</label>
              <StatusPicker value={status} onChange={setStatus} />
            </div>
          </div>
        )}
        <div>
          <label className={labelCls}>Note</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} placeholder="Optional" className={inputCls} />
        </div>
      </div>

      <p className="text-[11px] text-slate-500">Saving adds these quantities to stock and updates each part&apos;s cost price.</p>
      <ModalFooter onCancel={onClose} submitLabel={`Save Invoice${total ? ` (${formatLKR(total)})` : ''}`} pending={pending} disabled={!supplierId || lines.length === 0} />
    </form>
  );
}

function StatusPicker({ value, onChange }: { value: PayStatus; onChange: (s: PayStatus) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as PayStatus)} className={inputCls}>
      {PAY_STATUSES.map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
    </select>
  );
}
