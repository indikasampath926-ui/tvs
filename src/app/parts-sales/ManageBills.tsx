'use client';

import { useMemo, useState } from 'react';
import { Ban, Pencil, Printer, Search, Trash2, Undo2, Wallet } from 'lucide-react';
import { deletePartsSale, recordCreditPayment, reverseInvoicePaymentAction, updatePartsSale } from '@/actions/billing';
import { BillDiscountInput } from '@/components/BillDiscountInput';
import { LineDiscountInput } from '@/components/LineDiscountInput';
import { PaymentGrid, sumPayments } from '@/components/PaymentLines';
import { useCan } from '@/components/Permissions';
import { SearchSelect } from '@/components/SearchSelect';
import { invoiceBalance } from '@/components/InvoicePrint';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { calcItemsSubtotal, formatLKR, isoDate, lineTotal } from '@/lib/format';
import type { Invoice, LineItem, Part, PaymentLine } from '@/lib/types';

const STATUS_CLS: Record<Invoice['status'], string> = {
  Paid: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  'Partial Credit': 'border-amber-200 bg-amber-50 text-amber-800',
  'Unpaid Credit': 'border-rose-200 bg-rose-50 text-rose-700',
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const small = 'rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs focus:border-blue-500 focus:outline-none';

/** Parts Sales → Manage Bill: find a parts sale bill and view, print, edit, take / reverse payments or cancel it. */
export function ManageBills({ sales, parts, cashiers, onPrint }: { sales: Invoice[]; parts: Part[]; cashiers: string[]; onPrint: (inv: Invoice) => void }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | 'credit' | 'paid'>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  // The bill is looked up by id, so the window shows the saved values after every change.
  const open = sales.find((s) => s.id === openId) ?? null;

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return sales.filter(
      (b) =>
        (status === 'all' || (status === 'credit' ? invoiceBalance(b) > 0 : invoiceBalance(b) <= 0)) &&
        (!from || b.date >= from) &&
        (!to || b.date <= to) &&
        (!s ||
          [b.invoiceNumber, b.customerName, b.customerPhone, b.cashierName ?? '', ...b.items.map((i) => i.name)].some((v) => (v ?? '').toLowerCase().includes(s))),
    );
  }, [sales, q, status, from, to]);

  return (
    <>
      <div className={`${cardCls} flex flex-wrap items-end gap-3 p-4`}>
        <div className="relative w-full sm:w-72">
          <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Bill no., customer, phone, cashier, part…"
            className={`${inputCls} w-full py-1.5 pl-8 text-xs`}
          />
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={small} title="Payment">
          <option value="all">All bills</option>
          <option value="credit">Balance to pay</option>
          <option value="paid">Fully paid</option>
        </select>
        <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={small} title="From" />
        <span className="self-center text-xs text-slate-400">to</span>
        <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={small} title="To" />
        {(q || status !== 'all' || from || to) && (
          <button
            type="button"
            onClick={() => {
              setQ('');
              setStatus('all');
              setFrom('');
              setTo('');
            }}
            className="self-center text-xs font-medium text-blue-600 hover:underline"
          >
            Clear filters
          </button>
        )}
        <span className="self-center text-xs text-slate-500 sm:ml-auto">
          <b className="text-slate-900">{shown.length}</b> bill{shown.length === 1 ? '' : 's'} · {formatLKR(shown.reduce((t, b) => t + b.totalAmount, 0))}
        </span>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Bill No.</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3 text-right">Items</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Paid</th>
                <th className="px-4 py-3 text-right">Balance</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {shown.length === 0 && <EmptyRow colSpan={9}>No bills match.</EmptyRow>}
              {shown.map((b) => {
                const bal = invoiceBalance(b);
                return (
                  <tr key={b.id} className="cursor-pointer hover:bg-slate-50/70" onClick={() => setOpenId(b.id)}>
                    <td className="px-4 py-2.5 font-semibold whitespace-nowrap text-blue-700">{b.invoiceNumber}</td>
                    <td className="px-4 py-2.5 text-xs whitespace-nowrap text-slate-600">
                      {b.date}
                      {b.cashierName && <div className="text-[11px] text-slate-400">Cashier: {b.cashierName}</div>}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-900">{b.customerName}</div>
                      {b.customerPhone && <div className="text-xs text-slate-500">{b.customerPhone}</div>}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-600">{b.items.reduce((t, i) => t + Number(i.qty), 0)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap text-slate-900">{formatLKR(b.totalAmount)}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap text-emerald-700">{formatLKR(b.paidAmount)}</td>
                    <td className={`px-4 py-2.5 text-right whitespace-nowrap ${bal > 0 ? 'font-semibold text-amber-700' : 'text-slate-400'}`}>{formatLKR(bal)}</td>
                    <td className="px-4 py-2.5">
                      <Badge cls={STATUS_CLS[b.status]}>{b.status}</Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button type="button" className={btn('secondary', 'sm')}>
                        <Pencil className="h-3.5 w-3.5" /> Manage
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={!!open} onClose={() => setOpenId(null)} title={open ? `Manage Bill — ${open.invoiceNumber}` : ''} size="max-w-4xl">
        {open && <BillManager key={open.id} bill={open} parts={parts} cashiers={cashiers} onPrint={() => onPrint(open)} onClose={() => setOpenId(null)} />}
      </Modal>
    </>
  );
}

type Mode = 'view' | 'edit' | 'pay';

function BillManager({ bill, parts, cashiers, onPrint, onClose }: { bill: Invoice; parts: Part[]; cashiers: string[]; onPrint: () => void; onClose: () => void }) {
  const can = useCan();
  const { pending, run } = useAction();
  const [mode, setMode] = useState<Mode>('view');
  const balance = invoiceBalance(bill);
  const canEdit = can('parts_sales', 'edit');
  const canCancel = can('parts_sales', 'delete');
  const canPay = can('billing', 'add');
  const canReverse = can('billing', 'edit');

  if (mode === 'edit') return <EditBill bill={bill} parts={parts} cashiers={cashiers} onDone={() => setMode('view')} />;
  if (mode === 'pay') return <TakePayment bill={bill} onDone={() => setMode('view')} />;

  return (
    <div className="space-y-4 p-6">
      <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-4">
        <Info label="Date">{bill.date}</Info>
        <Info label="Customer">
          {bill.customerName}
          {bill.customerPhone && <span className="block font-normal text-slate-500">{bill.customerPhone}</span>}
        </Info>
        <Info label="Cashier">{bill.cashierName || '—'}</Info>
        <Info label="Status">
          <Badge cls={STATUS_CLS[bill.status]}>{bill.status}</Badge>
          {balance > 0 && <span className="block font-normal text-slate-500">Due {bill.dueDate}</span>}
        </Info>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className={theadRowCls}>
              <th className="px-3 py-2">Part</th>
              <th className="px-3 py-2 text-right">Qty</th>
              <th className="px-3 py-2 text-right">Unit Price</th>
              <th className="px-3 py-2 text-right">Discount</th>
              <th className="px-3 py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {bill.items.map((i, n) => (
              <tr key={n}>
                <td className="px-3 py-2 font-medium text-slate-900">{i.name}</td>
                <td className="px-3 py-2 text-right">{i.qty}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap">{formatLKR(i.unitPrice)}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap text-slate-500">{i.discount ? formatLKR(i.discount) : '—'}</td>
                <td className="px-3 py-2 text-right font-semibold whitespace-nowrap">{formatLKR(lineTotal(i))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-200 bg-slate-50 text-xs">
            <Total label="Subtotal" value={bill.subtotal} />
            {bill.discount > 0 && <Total label="Bill discount" value={-bill.discount} />}
            <Total label="Total" value={bill.totalAmount} strong />
            <Total label="Paid" value={bill.paidAmount} />
            <Total label="Balance" value={balance} strong={balance > 0} />
          </tfoot>
        </table>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200">
        <p className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Payments</p>
        {bill.payments.length === 0 ? (
          <p className="px-3 py-3 text-xs text-slate-400">No payments — the whole bill is on credit.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-xs">
            {bill.payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="text-slate-600">
                  {p.date} • <strong className="text-slate-800">{p.method}</strong>
                  {p.bankName && <span className="text-slate-500"> • {p.bankName}</span>}
                  {p.note && <span className="text-slate-400"> — {p.note}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <strong className="text-slate-900">{formatLKR(p.amount)}</strong>
                  {canReverse && (
                    <button
                      type="button"
                      title="Reverse this payment (it goes back on credit)"
                      disabled={pending}
                      onClick={() =>
                        confirm(
                          `Reverse the ${p.method} payment of ${formatLKR(p.amount)} on ${p.date}?\n\nThe amount goes back on the bill as credit${p.method === 'Cash' ? ' and leaves the Cash Ledger' : p.bankName ? ` and its deposit leaves ${p.bankName} in the Bank Ledger` : ''}.`,
                        ) && run(() => reverseInvoicePaymentAction(p.id))
                      }
                      className="text-slate-300 hover:text-rose-600"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
        {canCancel && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              confirm(
                `Cancel bill ${bill.invoiceNumber} (${formatLKR(bill.totalAmount)})?\n\nIts parts go back into stock${bill.payments.length ? ` and its ${bill.payments.length} payment(s) are reversed (Cash / Bank Ledger)` : ''}. The bill is removed — this can't be undone.`,
              ) && run(() => deletePartsSale(bill.id), onClose)
            }
            className={btn('danger', 'sm')}
          >
            <Trash2 className="h-3.5 w-3.5" /> Cancel Bill
          </button>
        )}
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <button type="button" onClick={onPrint} className={btn('secondary', 'sm')}>
            <Printer className="h-3.5 w-3.5" /> Print
          </button>
          {balance > 0 && canPay && (
            <button type="button" onClick={() => setMode('pay')} className={btn('success', 'sm')}>
              <Wallet className="h-3.5 w-3.5" /> Take Payment
            </button>
          )}
          {canEdit && (
            <button type="button" onClick={() => setMode('edit')} className={btn('primary', 'sm')}>
              <Pencil className="h-3.5 w-3.5" /> Edit Bill
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-slate-500">{label}</p>
      <div className="mt-0.5 font-semibold text-slate-900">{children}</div>
    </div>
  );
}

function Total({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <tr>
      <td colSpan={4} className="px-3 py-1.5 text-right text-slate-500">
        {label}
      </td>
      <td className={`px-3 py-1.5 text-right whitespace-nowrap ${strong ? 'text-sm font-bold text-slate-900' : 'text-slate-700'}`}>{formatLKR(value)}</td>
    </tr>
  );
}

/** Credit still on the bill: take it now (cash, card or bank) — same as Record Payment in the Credit Ledger. */
function TakePayment({ bill, onDone }: { bill: Invoice; onDone: () => void }) {
  const balance = invoiceBalance(bill);
  const [lines, setLines] = useState<PaymentLine[]>([]);
  const { pending, run } = useAction();
  const paid = sumPayments(lines);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => recordCreditPayment(bill.id, { payments: lines.filter((l) => l.amount > 0) }), onDone);
      }}
      className="space-y-4 p-6"
    >
      <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs">
        <span className="font-medium text-amber-900">Balance on {bill.invoiceNumber}:</span>
        <span className="text-base font-bold text-amber-900">{formatLKR(balance)}</span>
      </div>
      <div>
        <label className={labelCls}>Payment</label>
        <PaymentGrid due={balance} lines={lines} onChange={setLines} />
      </div>
      <ModalFooter
        onCancel={onDone}
       
        submitLabel={`Save Payment${paid > 0 ? ` (${formatLKR(paid)})` : ''}`}
        pending={pending}
        disabled={paid <= 0 || paid > balance}
        variant="success"
      />
    </form>
  );
}

/** Edit the bill's parts, prices, discounts, cashier and walk-in details; new money for the balance can be taken here too. */
function EditBill({ bill, parts, cashiers, onDone }: { bill: Invoice; parts: Part[]; cashiers: string[]; onDone: () => void }) {
  const [items, setItems] = useState<LineItem[]>(() => bill.items.map((i) => ({ ...i })));
  const [discount, setDiscount] = useState(bill.discount);
  const [cashier, setCashier] = useState(bill.cashierName ?? '');
  const walkIn = !bill.customerId;
  const [name, setName] = useState(walkIn && bill.customerName !== 'Walk-in customer' ? bill.customerName : '');
  const [phone, setPhone] = useState(walkIn ? bill.customerPhone : '');
  const [lines, setLines] = useState<PaymentLine[]>([]);
  const { pending, run } = useAction();

  // Stock a line can use: what is on the shelf plus what this bill already holds of that part.
  const onBill = useMemo(() => {
    const m = new Map<number, number>();
    for (const i of bill.items) if (i.partId) m.set(i.partId, (m.get(i.partId) ?? 0) + Number(i.qty));
    return m;
  }, [bill.items]);
  const partById = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  const available = (partId: number | null) => (partId ? (partById.get(partId)?.stock ?? 0) + (onBill.get(partId) ?? 0) : 0);
  const options = useMemo(
    () =>
      parts
        .filter((p) => p.stock > 0 || onBill.has(p.id))
        .map((p) => ({ value: p.id, label: `${p.name} (${p.sku})`, hint: `${formatLKR(p.sellingPrice)} • ${p.stock} in stock` })),
    [parts, onBill],
  );

  const subtotal = calcItemsSubtotal(items);
  const total = round2(subtotal - discount);
  const due = round2(total - bill.paidAmount);
  const taking = sumPayments(lines);
  const left = round2(due - taking);
  const over = items.find((i) => i.partId && items.filter((x) => x.partId === i.partId).reduce((t, x) => t + Number(x.qty), 0) > available(i.partId));
  const problem =
    items.length === 0
      ? 'Add at least one part — or cancel the bill instead.'
      : over
        ? `Only ${available(over.partId)} of ${over.name} available.`
        : discount > subtotal
          ? 'The bill discount is more than the subtotal.'
          : due < 0
            ? `The new total is ${formatLKR(-due)} less than what was paid (${formatLKR(bill.paidAmount)}) — reverse a payment first.`
            : taking > due
              ? 'The payment is more than the balance.'
              : left > 0 && walkIn
                ? `A walk-in bill can't stay on credit — take the remaining ${formatLKR(left)} now.`
                : null;

  const setItem = (n: number, patch: Partial<LineItem>) => setItems((list) => list.map((it, k) => (k === n ? { ...it, ...patch } : it)));
  const addPart = (pid: number) => {
    const p = partById.get(pid);
    if (!p) return;
    const at = items.findIndex((i) => i.partId === pid);
    if (at >= 0) setItem(at, { qty: Number(items[at].qty) + 1 });
    else setItems((list) => [...list, { type: 'part', partId: p.id, name: p.name, qty: 1, unitPrice: p.sellingPrice, discount: 0 }]);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            updatePartsSale(bill.id, {
              items,
              discount,
              cashierName: cashier,
              name,
              phone,
              payments: lines.filter((l) => l.amount > 0),
            }),
          onDone,
        );
      }}
      className="space-y-4 p-6"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {walkIn ? (
          <>
            <div>
              <label className={labelCls}>Customer name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Walk-in customer" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Phone</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} placeholder="Optional" className={inputCls} />
            </div>
          </>
        ) : (
          <div className="sm:col-span-2">
            <label className={labelCls}>Customer</label>
            <p className="py-2 text-sm font-medium text-slate-900">
              {bill.customerName} <span className="font-normal text-slate-500">{bill.customerPhone}</span>
            </p>
          </div>
        )}
        <div>
          <label className={labelCls}>Cashier</label>
          <select value={cashier} onChange={(e) => setCashier(e.target.value)} className={inputCls}>
            <option value="">—</option>
            {[...new Set([...(bill.cashierName ? [bill.cashierName] : []), ...cashiers])].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className={labelCls}>Add a part</label>
        <SearchSelect options={options} value={0} onChange={addPart} placeholder="Search part name or no. to add it…" />
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className={theadRowCls}>
              <th className="px-3 py-2">Part</th>
              <th className="w-20 px-3 py-2 text-right">Qty</th>
              <th className="w-28 px-3 py-2 text-right">Unit Price</th>
              <th className="px-3 py-2 text-right">Discount</th>
              <th className="px-3 py-2 text-right">Amount</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.length === 0 && <EmptyRow colSpan={6}>No parts — add one above.</EmptyRow>}
            {items.map((i, n) => (
              <tr key={`${i.partId}-${n}`}>
                <td className="px-3 py-2">
                  <div className="font-medium text-slate-900">{i.name}</div>
                  <div className="text-[11px] text-slate-400">{available(i.partId)} available</div>
                </td>
                <td className="px-3 py-2 text-right">
                  <input
                    type="number"
                    min={1}
                    step={1}
                    required
                    value={i.qty}
                    onChange={(e) => setItem(n, { qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
                    className={`${small} w-16 text-right`}
                  />
                </td>
                <td className="px-3 py-2 text-right">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={i.unitPrice}
                    onChange={(e) => setItem(n, { unitPrice: Number(e.target.value) || 0 })}
                    className={`${small} w-24 text-right`}
                  />
                </td>
                <td className="px-3 py-2">
                  <LineDiscountInput gross={Number(i.qty) * Number(i.unitPrice)} discount={i.discount ?? 0} onChange={(d) => setItem(n, { discount: d })} />
                </td>
                <td className="px-3 py-2 text-right font-semibold whitespace-nowrap">{formatLKR(lineTotal(i))}</td>
                <td className="px-2 py-2">
                  <button type="button" title="Remove this part" onClick={() => setItems((list) => list.filter((_, k) => k !== n))} className="text-slate-300 hover:text-rose-600">
                    <Ban className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <BillDiscountInput subtotal={subtotal} discount={discount} onChange={setDiscount} labelClassName={labelCls} inputClassName={inputCls} />
        </div>
        <div className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
          <Row label="Subtotal" value={subtotal} />
          <Row label="New total" value={total} strong />
          <Row label={`Was ${formatLKR(bill.totalAmount)} • already paid`} value={bill.paidAmount} />
          <Row label="Balance" value={due} strong />
        </div>
      </div>

      {due > 0 && (
        <div>
          <label className={labelCls}>Take payment now {walkIn ? '*' : '(optional — the rest stays on credit)'}</label>
          <PaymentGrid due={due} lines={lines} onChange={setLines} />
        </div>
      )}

      {problem && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{problem}</p>}
      <p className="text-[11px] text-slate-500">
        Stock moves by the difference only. Payments already taken stay on the bill (dated as before); a new payment is dated {isoDate()}.
      </p>
      <ModalFooter onCancel={onDone} submitLabel="Save Changes" pending={pending} disabled={!!problem} />
    </form>
  );
}

function Row({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-slate-500">{label}</span>
      <span className={strong ? 'font-bold text-slate-900' : 'text-slate-700'}>{formatLKR(value)}</span>
    </div>
  );
}
