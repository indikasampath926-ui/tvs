'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { FilePlus, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { createPurchaseInvoice, deletePurchaseInvoice, setChequeStatus, updatePurchaseInvoice } from '@/actions/purchases';
import { useCan } from '@/components/Permissions';
import { InfoTip } from '@/components/InfoTip';
import { SupplierPayCell } from '@/components/SupplierPayment';
import { addSupplier } from '@/actions/suppliers';
import { PartPicker } from '@/components/PartPicker';
import { SearchSelect } from '@/components/SearchSelect';
import { SupplierLedger } from './SupplierLedger';
import { ClearChequeModal, type ClearCheque } from './ClearChequeModal';
import type { LedgerEntry, LedgerPending } from '@/lib/supplier-ledger';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { formatLKR, isoDate } from '@/lib/format';
import { PART_CATEGORIES, type ChequeStatus, type Part, type PurchaseInvoice, type PurchasePayType, type Supplier } from '@/lib/types';

const TYPE_CLS: Record<PurchasePayType, string> = {
  Cash: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Credit: 'border-amber-200 bg-amber-50 text-amber-800',
  Cheque: 'border-blue-200 bg-blue-50 text-blue-700',
};

/** A cheque given to a supplier; date = the date written on it. */
type Cheque = {
  key: string;
  kind: 'bill' | 'payment';
  id: number;
  date: string;
  supplier: string;
  billNo: string | null;
  chequeNo: string | null;
  bank: string | null;
  amount: number;
  status: ChequeStatus;
  /** What marking it Paid settles: the bill's balance (bill cheque) or the payment amount. */
  settle: number;
  /** Payment cheques: the Bank Ledger bank it was withdrawn from (null = not in the Bank Ledger yet). */
  bankName: string | null;
};

export function PurchasesView({
  purchases,
  suppliers,
  parts,
  ledger,
  initialTab,
  initialSupplierId,
}: {
  purchases: PurchaseInvoice[];
  suppliers: Supplier[];
  parts: Part[];
  /** Supplier Ledger tab: purchases, payments and warranty movements per supplier. */
  ledger: { entries: LedgerEntry[]; pending: LedgerPending[] };
  /** From the URL (?tab=…&supplier=…): the tab, and the supplier the Supplier Ledger opens on. */
  initialTab?: 'bills' | 'cheques' | 'credit' | 'paid' | 'ledger';
  initialSupplierId?: number;
}) {
  const [q, setQ] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<PurchaseInvoice | null>(null);
  const can = useCan();
  const canEdit = can('purchases', 'edit');
  const canDelete = can('purchases', 'delete');
  const canActions = canEdit || canDelete;
  const { pending, run } = useAction();

  // Invoice tabs: all • credit still owed • fully settled (cash bills, and credit / cheque bills paid in full).
  const [tab, setTab] = useState<'bills' | 'cheques' | 'credit' | 'paid' | 'ledger'>(initialTab ?? 'bills');
  const creditDue = useMemo(() => purchases.filter((p) => p.paymentType === 'Credit' && p.status !== 'Done'), [purchases]);
  const settled = useMemo(() => purchases.filter((p) => p.status === 'Done'), [purchases]);
  const shown = useMemo(() => {
    const base = tab === 'credit' ? creditDue : tab === 'paid' ? settled : purchases;
    const s = q.trim().toLowerCase();
    if (!s) return base;
    return base.filter(
      (p) =>
        [p.supplierName, p.billNo ?? '', p.chequeNo ?? '', p.paymentType, p.status].some((v) => v.toLowerCase().includes(s)) ||
        p.items.some((i) => i.name.toLowerCase().includes(s)),
    );
  }, [purchases, creditDue, settled, tab, q]);

  // Cheques given to suppliers, by the date written on them (when the money leaves the bank).
  // A cheque bill counts once (its total); a cheque used to pay a credit bill counts by its payment.
  const today = isoDate();
  const [showPast, setShowPast] = useState(false);
  const [clearing, setClearing] = useState<ClearCheque | null>(null);
  /** Paid → ask for the bank & date when money still has to move; Pending → confirm undoing the payment / withdrawal. */
  const changeCheque = (c: Cheque, to: ChequeStatus) => {
    if (to === c.status) return;
    if (to === 'Done' && ((c.kind === 'bill' && c.settle > 0) || (c.kind === 'payment' && !c.bankName))) {
      setClearing({ kind: c.kind, id: c.id, supplier: c.supplier, billNo: c.billNo, chequeNo: c.chequeNo, bank: c.bank, date: c.date, amount: c.kind === 'bill' ? c.settle : c.amount });
      return;
    }
    if (
      to === 'Pending' &&
      c.kind === 'bill' &&
      !confirm(`Set cheque${c.chequeNo ? ` #${c.chequeNo}` : ''} back to Pending? Its payment (Supplier Ledger) and bank withdrawal (Bank Ledger) are removed.`)
    )
      return;
    run(() => setChequeStatus(c.kind, c.id, to));
  };
  const allCheques = useMemo(() => {
    const list: Cheque[] = [];
    for (const p of purchases) {
      if (p.paymentType === 'Cheque' && p.dueDate)
        list.push({
          key: `b${p.id}`,
          kind: 'bill',
          id: p.id,
          date: p.dueDate,
          supplier: p.supplierName,
          billNo: p.billNo,
          chequeNo: p.chequeNo,
          bank: p.chequeBank,
          amount: p.total,
          status: p.chequeStatus,
          settle: Math.round((p.total - p.paidAmount) * 100) / 100,
          bankName: null,
        });
      else
        for (const pay of p.payments)
          if (pay.method === 'Cheque')
            list.push({
              key: `p${pay.id}`,
              kind: 'payment',
              id: pay.id,
              date: pay.date,
              supplier: p.supplierName,
              billNo: p.billNo,
              chequeNo: pay.chequeNo,
              bank: null,
              amount: pay.amount,
              status: pay.chequeStatus,
              settle: pay.amount,
              bankName: pay.bankName,
            });
    }
    return list.sort((a, b) => a.date.localeCompare(b.date) || a.supplier.localeCompare(b.supplier));
  }, [purchases]);
  // Still to clear: Pending cheques (overdue ones too — their date has passed but they are not marked Done yet).
  const upcoming = allCheques.filter((c) => c.status === 'Pending');
  const shownCheques = useMemo(() => {
    const s = q.trim().toLowerCase();
    return allCheques.filter(
      (c) =>
        (showPast || c.date >= today || c.status === 'Pending') &&
        (!s || [c.supplier, c.billNo ?? '', c.chequeNo ?? '', c.bank ?? ''].some((v) => v.toLowerCase().includes(s))),
    );
  }, [allCheques, showPast, q, today]);
  const chequeGroups = useMemo(() => {
    const m = new Map<string, Cheque[]>();
    for (const c of shownCheques) m.set(c.date, [...(m.get(c.date) ?? []), c]);
    return [...m.entries()];
  }, [shownCheques]);
  const sumOf = (list: Cheque[]) => list.reduce((t, c) => t + c.amount, 0);
  const within = (days: number) => sumOf(upcoming.filter((c) => c.date <= isoDate(days)));
  const daysLabel = (d: string) => {
    const n = Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
    return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n > 1 ? `in ${n} days` : n === -1 ? 'Yesterday' : `${-n} days ago`;
  };

  const outstanding = purchases.filter((p) => p.paymentType !== 'Cash' && p.status !== 'Done').reduce((s, p) => s + (p.total - p.paidAmount), 0);

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['bills', `Supplier Invoices (${purchases.length})`],
            ['cheques', `Upcoming Cheques (${upcoming.length})`],
            ['credit', `Credit Payments (${creditDue.length})`],
            ['paid', `Paid Payments (${settled.length})`],
            ['ledger', 'Supplier Ledger'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${tab === k ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'ledger' && <SupplierLedger suppliers={suppliers} entries={ledger.entries} pending={ledger.pending} purchases={purchases} parts={parts} initialSupplierId={initialSupplierId} />}
      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center ${tab === 'ledger' ? 'hidden' : ''}`}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Supplier, bill no, cheque, part…"
              className={`${inputCls} w-64 py-1.5 pl-8 text-xs`}
            />
          </div>
          {tab === 'bills' ? (
            <span className="text-xs text-slate-500">
              Unpaid credit / cheques: <strong className="text-amber-700">{formatLKR(outstanding)}</strong>
            </span>
          ) : tab === 'credit' ? (
            <>
              <span className="text-xs text-slate-500">
                Credit still owed: <strong className="text-amber-700">{formatLKR(creditDue.reduce((t, p) => t + (p.total - p.paidAmount), 0))}</strong>
              </span>
              <span className="text-xs text-slate-500">
                Overdue:{' '}
                <strong className="text-rose-700">
                  {formatLKR(creditDue.filter((p) => p.dueDate && p.dueDate < today).reduce((t, p) => t + (p.total - p.paidAmount), 0))}
                </strong>
              </span>
            </>
          ) : tab === 'paid' ? (
            <span className="text-xs text-slate-500">
              Fully paid: <strong className="text-emerald-700">{formatLKR(settled.reduce((t, p) => t + p.total, 0))}</strong>
            </span>
          ) : (
            <>
              <span className="text-xs text-slate-500">
                Next 7 days: <strong className="text-rose-700">{formatLKR(within(7))}</strong>
              </span>
              <span className="text-xs text-slate-500">
                Next 30 days: <strong className="text-amber-700">{formatLKR(within(30))}</strong>
              </span>
              <span className="text-xs text-slate-500">
                All upcoming: <strong className="text-slate-900">{formatLKR(sumOf(upcoming))}</strong>
              </span>
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} className="rounded" />
                Show past cleared cheques
              </label>
            </>
          )}
        </div>
        {can('purchases', 'add') && (
          <button onClick={() => setAddOpen(true)} className={`${btn('primary')} self-start sm:self-auto`}>
            <FilePlus className="h-4 w-4" /> Add Supplier Invoice
          </button>
        )}
      </div>

      {tab === 'cheques' && (
        <div className={`${cardCls} overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className={theadRowCls}>
                  <th className="px-4 py-3">Cheque Date</th>
                  <th className="px-4 py-3">Supplier / Bill</th>
                  <th className="px-4 py-3">Cheque No / Bank</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="w-36 px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="text-sm">
                {chequeGroups.length === 0 && <EmptyRow colSpan={5}>{q ? 'No cheques match your search.' : 'No upcoming cheque payments.'}</EmptyRow>}
                {chequeGroups.map(([date, list]) => (
                  <Fragment key={date}>
                    {/* One band per release date with that day's total */}
                    <tr
                      className={`border-t border-slate-200 ${date < today ? 'bg-slate-50 text-slate-500' : date <= isoDate(7) ? 'bg-rose-50/60' : 'bg-blue-50/50'}`}
                    >
                      <td colSpan={3} className="px-4 py-2 text-xs font-semibold">
                        {date} <span className="ml-1 font-normal text-slate-500">({daysLabel(date)})</span>
                        <span className="ml-2 font-normal text-slate-400">
                          {list.length} cheque{list.length === 1 ? '' : 's'}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right text-sm font-bold whitespace-nowrap text-slate-900">{formatLKR(sumOf(list))}</td>
                      <td className="px-4 py-2 text-xs text-slate-500">
                        {list.filter((c) => c.status === 'Pending').length ? `${list.filter((c) => c.status === 'Pending').length} pending` : 'All done'}
                      </td>
                    </tr>
                    {list.map((c) => (
                      <tr key={c.key} className={`border-t border-slate-100 hover:bg-slate-50/70 ${c.status === 'Done' ? 'opacity-60' : ''}`}>
                        <td className="px-4 py-2.5 text-xs text-slate-400">{date}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900">{c.supplier}</div>
                          {c.billNo && <div className="text-xs text-slate-500">Invoice #{c.billNo}</div>}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-600">
                          {c.chequeNo ? `#${c.chequeNo}` : '—'}
                          {c.bank && ` • ${c.bank}`}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap text-slate-900">{formatLKR(c.amount)}</td>
                        <td className="px-4 py-2.5">
                          <select
                            value={c.status}
                            disabled={pending || !canEdit}
                            onChange={(e) => changeCheque(c, e.target.value as ChequeStatus)}
                            title="Paid = the cheque has cleared: the payment goes into the Supplier Ledger and the money out of the Bank Ledger"
                            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold focus:outline-none ${c.status === 'Done' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}
                          >
                            <option value="Pending">Pending</option>
                            <option value="Done">Paid</option>
                          </select>
                          {c.status === 'Pending' && c.date < today && <div className="mt-0.5 text-[10px] font-semibold text-rose-600">Date passed</div>}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
              {shownCheques.length > 0 && (
                <tfoot className="border-t border-slate-200 bg-slate-50">
                  <tr>
                    <td colSpan={3} className="px-4 py-2.5 text-right text-sm font-semibold text-slate-600">
                      Total ({shownCheques.length} cheque{shownCheques.length === 1 ? '' : 's'})
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold whitespace-nowrap text-slate-900">{formatLKR(sumOf(shownCheques))}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">
                      Pending <b className="text-amber-700">{formatLKR(sumOf(shownCheques.filter((c) => c.status === 'Pending')))}</b>
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {tab !== 'cheques' && tab !== 'ledger' && (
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
                  {canActions && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {shown.length === 0 && (
                  <EmptyRow colSpan={canActions ? 7 : 6}>
                    {q
                      ? 'No supplier invoices match your search.'
                      : tab === 'credit'
                        ? 'No credit owed to suppliers — every credit invoice is paid.'
                        : tab === 'paid'
                          ? 'No fully paid supplier invoices yet.'
                          : 'No supplier invoices yet — click “Add Supplier Invoice”.'}
                  </EmptyRow>
                )}
                {shown.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-600">{p.billDate}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{p.supplierName}</div>
                      {p.billNo && (
                        <div className="text-xs text-slate-500">
                          Invoice #{p.billNo}
                          {p.orderNo ? ` • CO ${p.orderNo}` : ''}
                        </div>
                      )}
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
                      {p.paymentType === 'Credit' && p.dueDate && (
                        <div className={`mt-1 ${p.status !== 'Done' && p.dueDate < today ? 'font-semibold text-rose-600' : 'text-slate-400'}`}>
                          Due {p.dueDate}
                          {p.status !== 'Done' && p.dueDate < today && ' • overdue'}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {p.paymentType === 'Cash' ? <Badge cls="border-emerald-200 bg-emerald-50 text-emerald-700">Paid</Badge> : <SupplierPayCell bill={p} />}
                    </td>
                    {canActions && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {canEdit && (
                          <button type="button" title="Edit" onClick={() => setEditing(p)} className="mr-2 text-blue-500 hover:text-blue-700">
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            title="Delete"
                            disabled={pending}
                            onClick={() =>
                              confirm(
                                `Delete supplier invoice${p.billNo ? ` #${p.billNo}` : ''} from ${p.supplierName} (${formatLKR(p.total)})?\n\nIts parts will be taken out of stock and its payments removed.`,
                              ) && run(() => deletePurchaseInvoice(p.id))
                            }
                            className="text-rose-400 hover:text-rose-700"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ClearChequeModal cheque={clearing} onClose={() => setClearing(null)} />
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Supplier Invoice" size="max-w-5xl">
        {addOpen && <PurchaseForm suppliers={suppliers} parts={parts} onClose={() => setAddOpen(false)} />}
      </Modal>
      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Edit Supplier Invoice${editing?.billNo ? ` #${editing.billNo}` : ''}`} size="max-w-5xl">
        {editing && <PurchaseForm key={editing.id} bill={editing} suppliers={suppliers} parts={parts} onClose={() => setEditing(null)} />}
      </Modal>
    </>
  );
}

/** partId = existing part; newPart = item to create in Spare Parts when the invoice is saved. */
type Line = {
  partId: number | null;
  newPart?: { category: string };
  sku: string;
  name: string;
  /** Unit price — the supplier's selling price; becomes the part's selling price. */
  unitPrice: number;
  /** Profit margin: % of the unit price (marginPct) or a rupee amount. Unit cost = unit price − margin. */
  marginPct: boolean;
  margin: number;
  /** Worked out from the unit price and margin (typing it changes the margin instead); becomes the part's cost price. */
  unitCost: number;
  qty: number;
  discount: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const lineValue = (l: Line) => Math.max(0, l.qty * l.unitCost - l.discount);
/** Unit cost from the unit price less the margin (% of the price, or rupees) — e.g. Rs. 1,000 at 20% → Rs. 800. */
const costOf = (price: number, pct: boolean, margin: number) => round2(Math.max(0, pct ? price * (1 - margin / 100) : price - margin));
/** Margin between this unit price and unit cost. */
const marginFrom = (price: number, cost: number, pct: boolean) => (pct ? (price > 0 ? round2(((price - cost) / price) * 100) : 0) : round2(price - cost));

/** Laid out like a supplier's printed invoice: header details, then No / Item No / Description / Unit Price / Profit Margin / Unit Cost / Qty / Value. */
function PurchaseForm({ bill, suppliers, parts, onClose }: { bill?: PurchaseInvoice; suppliers: Supplier[]; parts: Part[]; onClose: () => void }) {
  // bill = editing an existing invoice: the form starts with its details and lines.
  const [supplierId, setSupplierId] = useState(bill?.supplierId ?? 0);
  const [billNo, setBillNo] = useState(bill?.billNo ?? '');
  const [billDate, setBillDate] = useState(bill?.billDate ?? isoDate());
  const [dueDate, setDueDate] = useState(bill?.paymentType === 'Credit' ? (bill.dueDate ?? '') : '');
  const [lines, setLines] = useState<Line[]>(() =>
    (bill?.items ?? []).map((i) => ({
      partId: i.partId,
      sku: parts.find((x) => x.id === i.partId)?.sku ?? '',
      name: i.name,
      ...(() => {
        const unitPrice = parts.find((x) => x.id === i.partId)?.sellingPrice ?? i.unitCost;
        return { unitPrice, marginPct: true, margin: marginFrom(unitPrice, i.unitCost, true), unitCost: i.unitCost };
      })(),
      qty: i.qty,
      discount: i.discount,
    })),
  );
  const [pick, setPick] = useState<Part | null>(null);
  // Entry row: type the unit price and the margin — the unit cost is worked out (typing the cost changes the margin).
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('1');
  const [marginPct, setMarginPct] = useState(true);
  const [margin, setMargin] = useState('');
  const [cost, setCost] = useState('');
  const entryCost = (p: string, pct: boolean, m: string) => (p === '' ? '' : String(costOf(Number(p) || 0, pct, Number(m) || 0)));
  // 'New item' entry: create a part that isn't in Spare Parts yet.
  const [newMode, setNewMode] = useState(false);
  const [newSku, setNewSku] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<string>(PART_CATEGORIES[0]);
  const [payType, setPayType] = useState<PurchasePayType>(bill?.paymentType ?? 'Credit');
  const [chequeNo, setChequeNo] = useState(bill?.chequeNo ?? '');
  const [chequeBank, setChequeBank] = useState(bill?.chequeBank ?? '');
  const [chequeDate, setChequeDate] = useState(bill?.paymentType === 'Cheque' ? (bill.dueDate ?? '') : '');
  const [note, setNote] = useState(bill?.note ?? '');
  const { pending, run } = useAction();

  // "+ New" supplier, added without leaving the invoice.
  const [newSupOpen, setNewSupOpen] = useState(false);
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [selectSupplier, setSelectSupplier] = useState<string | null>(null);
  useEffect(() => {
    if (!selectSupplier) return;
    const found = suppliers.find((x) => x.name.toLowerCase() === selectSupplier.toLowerCase());
    if (found) {
      setSupplierId(found.id);
      setSelectSupplier(null);
    }
  }, [suppliers, selectSupplier]);
  const supplierOptions = useMemo(() => suppliers.map((s) => ({ value: s.id, label: s.name, hint: s.phone ?? undefined })), [suppliers]);
  const total = lines.reduce((s, l) => s + lineValue(l), 0);
  const totalQty = lines.reduce((s, l) => s + l.qty, 0);

  const canAdd = price !== '' && cost !== '' && (newMode ? !!newSku.trim() && !!newName.trim() : !!pick);

  const addLine = () => {
    const p = Number(price);
    const c = Number(cost);
    const q = Number(qty);
    if (!canAdd || !(q >= 1) || !(p >= 0) || !(c >= 0)) return;
    const m = Number(margin) || 0;
    if (newMode) {
      const sku = newSku.trim().toUpperCase();
      if (lines.some((l) => l.sku === sku) || parts.some((x) => x.sku.toUpperCase() === sku)) {
        alert(`Item No ${sku} already exists — pick it from the part search instead.`);
        return;
      }
      setLines((ls) => [
        ...ls,
        {
          partId: null,
          newPart: { category: newCategory },
          sku,
          name: newName.trim(),
          unitPrice: p,
          marginPct,
          margin: m,
          unitCost: c,
          qty: q,
          discount: 0,
        },
      ]);
      setNewSku('');
      setNewName('');
    } else if (pick) {
      setLines((ls) => [
        ...ls,
        { partId: pick.id, sku: pick.sku, name: pick.name, unitPrice: p, marginPct, margin: m, unitCost: c, qty: q, discount: 0 },
      ]);
    }
    setPick(null);
    setPrice('');
    setMargin('');
    setCost('');
    setQty('1');
  };
  const update = (i: number, patch: Partial<Line>) =>
    setLines((ls) =>
      ls.map((l, k) =>
        k === i ? { ...l, ...patch, discount: Math.min(patch.discount ?? l.discount, (patch.qty ?? l.qty) * (patch.unitCost ?? l.unitCost)) } : l,
      ),
    );
  // A line's unit price or margin changed → work its unit cost out again.
  const updatePricing = (i: number, l: Line, patch: Partial<Pick<Line, 'unitPrice' | 'marginPct' | 'margin'>>) => {
    const next = { ...l, ...patch };
    update(i, { ...patch, unitCost: costOf(next.unitPrice, next.marginPct, next.margin) });
  };

  const cell = `${inputCls} py-1 text-xs`;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => {
          const input = {
            supplierId,
            // Not on this form: kept as they were on the bill.
            creditDays: bill?.creditDays ?? undefined,
            deliveryDate: bill?.deliveryDate ?? undefined,
            orderNo: bill?.orderNo ?? undefined,
            billNo,
            billDate,
            items: lines.map((l) => {
              const sellingPrice = l.unitPrice;
              const { qty, unitCost, discount } = l;
              return l.newPart
                ? { newPart: { sku: l.sku, name: l.name, category: l.newPart.category, sellingPrice }, qty, unitCost, discount, sellingPrice }
                : { partId: l.partId!, qty, unitCost, discount, sellingPrice };
            }),
            paymentType: payType,
            dueDate: payType === 'Credit' ? dueDate || undefined : payType === 'Cheque' ? chequeDate : undefined,
            chequeNo: payType === 'Cheque' ? chequeNo : undefined,
            chequeBank: payType === 'Cheque' ? chequeBank : undefined,
            note,
          };
          return bill ? updatePurchaseInvoice(bill.id, input) : createPurchaseInvoice(input);
        }, onClose);
      }}
      className="space-y-4 p-6"
    >
      {/* Header — like the top of the supplier's invoice */}
      <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 p-4 md:grid-cols-2">
        <div className="space-y-3">
          <div>
            <label className={labelCls}>Supplier *</label>
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <SearchSelect
                  options={supplierOptions}
                  value={supplierId}
                  onChange={setSupplierId}
                  placeholder="Select supplier"
                  emptyText="No supplier with that name"
                />
              </div>
              <button
                type="button"
                onClick={() => setNewSupOpen((v) => !v)}
                title="Add a new supplier"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 text-sm font-medium whitespace-nowrap text-blue-600 transition-colors hover:bg-blue-100"
              >
                <Plus className="h-4 w-4" /> New
              </button>
            </div>
            {newSupOpen && (
              <div className="mt-2 space-y-2 rounded-lg border border-blue-100 bg-blue-50/40 p-2.5">
                <input
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  maxLength={120}
                  placeholder="Supplier name *"
                  className={`${inputCls} py-1.5 text-xs`}
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    maxLength={20}
                    placeholder="Phone"
                    className={`${inputCls} py-1.5 text-xs`}
                  />
                  <input
                    value={supAddress}
                    onChange={(e) => setSupAddress(e.target.value)}
                    maxLength={255}
                    placeholder="Address"
                    className={`${inputCls} py-1.5 text-xs`}
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setNewSupOpen(false)} className={btn('secondary', 'sm')}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={pending || !supName.trim()}
                    onClick={() =>
                      run(
                        () => addSupplier({ name: supName, phone: supPhone, address: supAddress }),
                        () => {
                          // The list refreshes after saving; select the new supplier once it appears.
                          setSelectSupplier(supName.trim());
                          setNewSupOpen(false);
                          setSupName('');
                          setSupPhone('');
                          setSupAddress('');
                        },
                      )
                    }
                    className={btn('primary', 'sm')}
                  >
                    Save Supplier
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="grid grid-cols-[110px_1fr] items-center gap-x-3 gap-y-2 text-sm">
          <span className="text-xs font-semibold text-slate-600 uppercase">Invoice No</span>
          <input value={billNo} onChange={(e) => setBillNo(e.target.value)} maxLength={50} placeholder="e.g. CD 981866444" className={inputCls} />
          <span className="text-xs font-semibold text-slate-600 uppercase">Invoice Date *</span>
          <input type="date" required max={isoDate()} value={billDate} onChange={(e) => setBillDate(e.target.value)} className={inputCls} />
        </div>
      </div>

      {/* Items — No / Item No / Description / Unit Price / Profit Margin / Unit Cost / Qty / Value */}
      <div className="overflow-x-auto rounded-lg border border-slate-300">
        <table className="w-full min-w-[760px] text-left text-xs">
          <thead className="border-b border-slate-300 bg-slate-100 text-[11px] font-semibold text-slate-600 uppercase">
            <tr>
              <th className="w-8 px-2 py-2">No</th>
              <th className="w-24 px-2 py-2">Item No</th>
              <th className="px-2 py-2">Description</th>
              <th className="w-24 px-2 py-2 text-right">
                Unit Price <InfoTip>The supplier&apos;s selling price — saving makes it the part&apos;s selling price.</InfoTip>
              </th>
              <th className="w-32 px-2 py-2">
                Profit Margin <InfoTip>Tick % for a percentage of the unit price; untick for rupees.</InfoTip>
              </th>
              <th className="w-24 px-2 py-2 text-right">
                Unit Cost <InfoTip>Unit price − profit margin (worked out; typing it changes the margin). Saving makes it the part&apos;s cost price.</InfoTip>
              </th>
              <th className="w-16 px-2 py-2 text-center">
                Qty <InfoTip>Saving adds these quantities to stock.</InfoTip>
              </th>
              <th className="w-28 px-2 py-2 text-right">Value</th>
              <th className="w-6" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {lines.map((l, i) => (
              <tr key={i}>
                <td className="px-2 py-1.5 text-slate-400">{i + 1}</td>
                <td className="px-2 py-1.5 font-mono text-[11px] text-slate-600">{l.sku}</td>
                <td className="px-2 py-1.5 text-slate-800">
                  {l.name}
                  {l.newPart && (
                    <span
                      className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700"
                      title={`New item: ${l.newPart.category}`}
                    >
                      NEW
                    </span>
                  )}
                </td>
                <td className="px-2 py-1">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={l.unitPrice}
                    onChange={(e) => updatePricing(i, l, { unitPrice: Math.max(0, Number(e.target.value) || 0) })}
                    title="The supplier's selling price (works the unit cost out again)"
                    className={`${cell} text-right font-semibold`}
                  />
                </td>
                <td className="px-2 py-1">
                  <MarginInput
                    pct={l.marginPct}
                    value={String(l.margin)}
                    // Switching % ↔ Rs keeps the same unit cost.
                    onPct={(pct) => update(i, { marginPct: pct, margin: marginFrom(l.unitPrice, l.unitCost, pct) })}
                    onValue={(v) => updatePricing(i, l, { margin: Number(v) || 0 })}
                    cell={cell}
                  />
                </td>
                <td className="px-2 py-1">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={l.unitCost}
                    onChange={(e) => {
                      const c = Math.max(0, Number(e.target.value) || 0);
                      update(i, { unitCost: c, margin: marginFrom(l.unitPrice, c, l.marginPct) });
                    }}
                    title="Unit price − profit margin (typing it changes the margin)"
                    className={`${cell} text-right`}
                  />
                </td>
                <td className="px-2 py-1">
                  <input
                    type="number"
                    min={1}
                    value={l.qty}
                    onChange={(e) => update(i, { qty: Math.max(1, Number(e.target.value) || 1) })}
                    className={`${cell} text-center`}
                  />
                </td>
                <td className="px-2 py-1.5 text-right font-semibold whitespace-nowrap text-slate-900">{formatLKR(lineValue(l))}</td>
                <td className="px-1 text-right">
                  <button
                    type="button"
                    onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))}
                    className="text-rose-500 hover:text-rose-700"
                    title="Remove line"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {/* Entry row — pick an existing part, or press + to create a new item */}
            <tr className="bg-blue-50/40">
              <td className="px-2 py-1.5 align-top text-slate-400">{lines.length + 1}</td>
              <td colSpan={2} className="px-2 py-1 align-top">
                <div className="flex items-start gap-1">
                  <button
                    type="button"
                    onClick={() => setNewMode((v) => !v)}
                    title={newMode ? 'Pick an existing part instead' : 'New item (not in Spare Parts yet)'}
                    className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      newMode ? 'border-slate-300 bg-white text-slate-500 hover:bg-slate-100' : 'border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100'
                    }`}
                  >
                    {newMode ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    {newMode ? (
                      <div className="space-y-1">
                        <div className="grid grid-cols-[90px_1fr] gap-1">
                          <input
                            value={newSku}
                            onChange={(e) => setNewSku(e.target.value.toUpperCase())}
                            maxLength={40}
                            placeholder="Item No *"
                            className={`${cell} font-mono uppercase`}
                          />
                          <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={150} placeholder="Description *" className={cell} />
                        </div>
                        <select value={newCategory} onChange={(e) => setNewCategory(e.target.value)} className={cell} title="Category">
                          {PART_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <PartPicker
                        parts={parts}
                        value={pick?.id ?? null}
                        onChange={(p) => {
                          setPick(p);
                          if (p) {
                            // Start from the part's current selling price and cost; type the invoice's price / margin over them.
                            setPrice(String(p.sellingPrice));
                            setCost(String(p.costPrice));
                            setMargin(String(marginFrom(p.sellingPrice, p.costPrice, marginPct)));
                          }
                        }}
                      />
                    )}
                  </div>
                </div>
              </td>
              <td className="px-2 py-1 align-top">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={price}
                  onChange={(e) => {
                    setPrice(e.target.value);
                    setCost(entryCost(e.target.value, marginPct, margin));
                  }}
                  placeholder="Unit price"
                  title="The supplier's selling price"
                  className={`${cell} text-right font-semibold`}
                />
              </td>
              <td className="px-2 py-1 align-top">
                <MarginInput
                  pct={marginPct}
                  value={margin}
                  onPct={(pct) => {
                    // Switching % ↔ Rs keeps the same unit cost.
                    if (price !== '' && cost !== '') setMargin(String(marginFrom(Number(price) || 0, Number(cost) || 0, pct)));
                    setMarginPct(pct);
                  }}
                  onValue={(v) => {
                    setMargin(v);
                    setCost(entryCost(price, marginPct, v));
                  }}
                  cell={cell}
                />
              </td>
              <td className="px-2 py-1 align-top">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={cost}
                  onChange={(e) => {
                    setCost(e.target.value);
                    if (price !== '' && e.target.value !== '') setMargin(String(marginFrom(Number(price) || 0, Number(e.target.value) || 0, marginPct)));
                  }}
                  placeholder="Unit cost"
                  title="Unit price − profit margin (worked out; typing it changes the margin)"
                  className={`${cell} text-right`}
                />
              </td>
              <td className="px-2 py-1 align-top">
                <input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} className={`${cell} text-center`} />
              </td>
              <td className="px-2 py-1 text-right align-top">
                <button
                  type="button"
                  onClick={addLine}
                  disabled={!canAdd}
                  className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-40"
                >
                  + Add
                </button>
              </td>
              <td />
            </tr>
          </tbody>
          <tfoot className="border-t-2 border-slate-300 bg-slate-50">
            <tr>
              <td colSpan={5} />
              <td className="px-2 py-2 text-right text-[11px] font-semibold text-slate-600 uppercase">Invoice Total</td>
              <td className="px-2 py-2 text-center font-bold text-slate-800">{totalQty || ''}</td>
              <td className="px-2 py-2 text-right text-sm font-bold whitespace-nowrap text-slate-900">{formatLKR(total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Payment */}
      <div className="space-y-3 rounded-lg border border-slate-200 p-3">
        <span className="block text-xs font-semibold text-slate-700">Payment</span>
        <div className="flex flex-wrap gap-2">
          {(['Cash', 'Credit', 'Cheque'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setPayType(t)}
              className={`rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors ${payType === t ? TYPE_CLS[t] + ' ring-2 ring-current/20 ring-offset-1' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
            >
              {t === 'Cash' ? 'Cash (paid now)' : t}
            </button>
          ))}
        </div>
        {payType === 'Credit' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>
                Pay By (optional) <InfoTip>Saved as unpaid — use Pay (here or in the Cash Ledger) when you pay the supplier, in full or in parts.</InfoTip>
              </label>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputCls} />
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
              <input
                value={chequeBank}
                onChange={(e) => setChequeBank(e.target.value)}
                maxLength={80}
                placeholder="e.g. Commercial Bank"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>
                Cheque Date * <InfoTip>Saved as unpaid — use Pay (here or in the Cash Ledger) when you pay the supplier, in full or in parts.</InfoTip>
              </label>
              <input type="date" required value={chequeDate} onChange={(e) => setChequeDate(e.target.value)} className={inputCls} />
            </div>
          </div>
        )}
        <div>
          <label className={labelCls}>Note</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} placeholder="Optional" className={inputCls} />
        </div>
      </div>

      <ModalFooter
        onCancel={onClose}
        submitLabel={`${bill ? 'Update' : 'Save'} Invoice${total ? ` (${formatLKR(total)})` : ''}`}
        pending={pending}
        disabled={!supplierId || lines.length === 0}
      />
    </form>
  );
}

/** Profit margin box: tick % (default) for a percentage of the unit price, untick for rupees. */
function MarginInput({
  pct,
  value,
  onPct,
  onValue,
  cell,
}: {
  pct: boolean;
  value: string;
  onPct: (pct: boolean) => void;
  onValue: (v: string) => void;
  cell: string;
}) {
  return (
    <div className="flex items-center gap-1">
      <label
        className="flex shrink-0 cursor-pointer items-center gap-0.5 text-[11px] font-semibold text-slate-600"
        title="Ticked: % of the unit price. Unticked: rupees."
      >
        <input type="checkbox" checked={pct} onChange={(e) => onPct(e.target.checked)} className="h-3.5 w-3.5 accent-blue-600" />%
      </label>
      <div className="relative min-w-0 flex-1">
        <input type="number" step="0.01" value={value} onChange={(e) => onValue(e.target.value)} placeholder="0" className={`${cell} pr-6 text-right`} />
        <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">{pct ? '%' : 'Rs'}</span>
      </div>
    </div>
  );
}
