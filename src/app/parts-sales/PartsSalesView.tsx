'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ListChecks, PackageOpen, Printer, Search, ShoppingCart, TrendingUp } from 'lucide-react';
import { createPartsSale } from '@/actions/billing';
import { InvoicePrintModal, invoiceBalance } from '@/components/InvoicePrint';
import { LineItemsEditor } from '@/components/LineItemsEditor';
import { PaymentGrid, sumPayments } from '@/components/PaymentLines';
import { Badge, EmptyRow, btn, cardCls, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { calcItemsSubtotal, formatLKR, isoDate } from '@/lib/format';
import type { Customer, Invoice, LineItem, Part, PaymentLine } from '@/lib/types';

const STATUS_CLS: Record<Invoice['status'], string> = {
  Paid: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  'Partial Credit': 'border-amber-200 bg-amber-50 text-amber-800',
  'Unpaid Credit': 'border-rose-200 bg-rose-50 text-rose-700',
};

type Period = 'all' | 'today' | 'week' | 'month' | 'custom';
const filterCls = 'rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none';
const B = ({ children }: { children: React.ReactNode }) => <span className="font-semibold text-slate-800">{children}</span>;

export function PartsSalesView({ sales, customers, parts, cashiers }: { sales: Invoice[]; customers: Customer[]; parts: Part[]; cashiers: string[] }) {
  const [q, setQ] = useState('');
  // The page opens on the New Sale form; the second tab lists the sales already made.
  const [tab, setTab] = useState<'new' | 'sold'>('new');
  // Bumped after each sale (or "Clear") to give the cashier a fresh, empty form.
  const [formKey, setFormKey] = useState(0);
  const [receipt, setReceipt] = useState<Invoice | null>(null);
  // Id of the newest sale when "Complete Sale" was clicked; the receipt opens once a newer one arrives.
  const [waitingAfter, setWaitingAfter] = useState<number | null>(null);
  const today = isoDate();
  const month = today.slice(0, 7);

  const stats = useMemo(() => {
    const units = (list: Invoice[]) => list.reduce((s, i) => s + i.items.reduce((u, it) => u + it.qty, 0), 0);
    const todays = sales.filter((s) => s.date === today);
    const months = sales.filter((s) => s.date.startsWith(month));
    return {
      todayTotal: todays.reduce((s, i) => s + i.totalAmount, 0),
      todayUnits: units(todays),
      monthTotal: months.reduce((s, i) => s + i.totalAmount, 0),
      monthUnits: units(months),
    };
  }, [sales, today, month]);

  // Sold Parts filters.
  const [period, setPeriod] = useState<Period>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState<'all' | 'paid' | 'credit'>('all');
  const [cashierF, setCashierF] = useState('');
  const [partF, setPartF] = useState('');
  const filtered = period !== 'all' || status !== 'all' || !!cashierF || !!partF || !!q;
  const clearFilters = () => {
    setPeriod('all');
    setFrom('');
    setTo('');
    setStatus('all');
    setCashierF('');
    setPartF('');
    setQ('');
  };

  // Options come from the sales themselves, so only cashiers / parts that were actually sold are listed.
  const cashierOptions = useMemo(() => [...new Set(sales.map((s) => s.cashierName).filter((c): c is string => !!c))].sort(), [sales]);
  const partOptions = useMemo(() => [...new Set(sales.flatMap((s) => s.items.map((it) => it.name)))].sort((a, b) => a.localeCompare(b)), [sales]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const [start, end] =
      period === 'today'
        ? [today, today]
        : period === 'week'
          ? [isoDate(-6), today]
          : period === 'month'
            ? [`${month}-01`, today]
            : period === 'custom'
              ? [from, to]
              : ['', ''];
    return sales.filter((i) => {
      if (start && i.date < start) return false;
      if (end && i.date > end) return false;
      if (status === 'paid' && i.status !== 'Paid') return false;
      if (status === 'credit' && i.status === 'Paid') return false;
      if (cashierF && i.cashierName !== cashierF) return false;
      if (partF && !i.items.some((it) => it.name === partF)) return false;
      if (!s) return true;
      return (
        [i.invoiceNumber, i.customerName, i.customerPhone].some((v) => v.toLowerCase().includes(s)) || i.items.some((it) => it.name.toLowerCase().includes(s))
      );
    });
  }, [sales, q, period, from, to, status, cashierF, partF, today, month]);

  const shownTotals = useMemo(
    () => ({
      amount: shown.reduce((t, i) => t + i.totalAmount, 0),
      // With a part picked, count only that part's units.
      units: shown.reduce((t, i) => t + i.items.filter((it) => !partF || it.name === partF).reduce((u, it) => u + it.qty, 0), 0),
      credit: shown.reduce((t, i) => t + invoiceBalance(i), 0),
    }),
    [shown, partF],
  );

  // Right after a sale is saved, open its receipt as soon as the new sale shows up in the list.
  const latest = sales[0];
  useEffect(() => {
    if (waitingAfter !== null && latest && latest.id !== waitingAfter) {
      setReceipt(latest);
      setWaitingAfter(null);
    }
  }, [waitingAfter, latest]);

  const card = (label: string, value: string, sub: string, Icon: typeof TrendingUp, tone: string) => (
    <div className={`${cardCls} p-4`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${tone}`}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <p className="mt-2 truncate text-xl font-bold text-slate-900 sm:text-2xl">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{sub}</p>
    </div>
  );

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {card('Parts Sales Today', formatLKR(stats.todayTotal), `${stats.todayUnits} parts sold`, TrendingUp, 'bg-emerald-50 text-emerald-600')}
        {card('Parts Sales This Month', formatLKR(stats.monthTotal), `${stats.monthUnits} parts sold`, PackageOpen, 'bg-blue-50 text-blue-600')}
      </div>

      <div className="flex w-fit gap-1 rounded-xl border border-slate-200 bg-white p-1">
        {(
          [
            ['new', 'New Sale', ShoppingCart],
            ['sold', `Sold Parts (${sales.length})`, ListChecks],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium transition ${
              tab === key ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>

      {tab === 'new' && (
        // Same width and heading as the old "New Spare Parts Sale" popup.
        <div className={`${cardCls} w-full max-w-3xl overflow-hidden`}>
          <NewSaleForm
            key={formKey}
            customers={customers}
            parts={parts}
            cashiers={cashiers}
            onClear={() => setFormKey((k) => k + 1)}
            onSaved={() => {
              setFormKey((k) => k + 1);
              setReceipt(null);
              setWaitingAfter(sales[0]?.id ?? 0);
            }}
          />
        </div>
      )}

      {tab === 'sold' && (
        <>
          <div className={`${cardCls} space-y-3 p-4`}>
            <div className="flex flex-wrap items-end gap-3">
              <div className="relative">
                <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Sale #, customer, phone, part…"
                  className={`${inputCls} w-64 py-1.5 pl-8 text-xs`}
                />
              </div>
              <select value={period} onChange={(e) => setPeriod(e.target.value as Period)} className={filterCls} title="Date">
                <option value="all">All dates</option>
                <option value="today">Today</option>
                <option value="week">Last 7 days</option>
                <option value="month">This month</option>
                <option value="custom">Pick dates…</option>
              </select>
              {period === 'custom' && (
                <>
                  <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={filterCls} title="From" />
                  <span className="self-center text-xs text-slate-400">to</span>
                  <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={filterCls} title="To" />
                </>
              )}
              <select value={partF} onChange={(e) => setPartF(e.target.value)} className={`${filterCls} max-w-56`} title="Part">
                <option value="">All parts</option>
                {partOptions.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={filterCls} title="Payment">
                <option value="all">Paid &amp; credit</option>
                <option value="paid">Paid only</option>
                <option value="credit">On credit</option>
              </select>
              <select value={cashierF} onChange={(e) => setCashierF(e.target.value)} className={filterCls} title="Cashier">
                <option value="">All cashiers</option>
                {cashierOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {filtered && (
                <button type="button" onClick={clearFilters} className="self-center text-xs font-medium text-blue-600 hover:underline">
                  Clear filters
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500">
              <B>{shown.length}</B> {shown.length === 1 ? 'sale' : 'sales'} · <B>{shownTotals.units}</B> {partF ? `× ${partF}` : 'parts'} · total{' '}
              <B>{formatLKR(shownTotals.amount)}</B>
              {shownTotals.credit > 0 && (
                <>
                  {' '}
                  · unpaid credit <span className="font-semibold text-amber-700">{formatLKR(shownTotals.credit)}</span>
                </>
              )}
            </p>
          </div>

          <div className={`${cardCls} overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className={theadRowCls}>
                    <th className="px-4 py-3">Sale #</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Parts</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {shown.length === 0 && (
                    <EmptyRow colSpan={7}>{filtered ? 'No sales match these filters.' : 'No parts sales yet — make one in the “New Sale” tab.'}</EmptyRow>
                  )}
                  {shown.map((s) => {
                    const bal = invoiceBalance(s);
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-semibold whitespace-nowrap text-slate-900">{s.invoiceNumber}</td>
                        <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-600">
                          {s.date}
                          {s.cashierName && <div className="text-[11px] text-slate-400">Cashier: {s.cashierName}</div>}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{s.customerName}</div>
                          {s.customerPhone && <div className="text-xs text-slate-500">{s.customerPhone}</div>}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {s.items.slice(0, 2).map((it, i) => (
                            <div key={i}>
                              {it.qty} × {it.name}
                            </div>
                          ))}
                          {s.items.length > 2 && <div className="text-slate-400">+ {s.items.length - 2} more</div>}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold whitespace-nowrap text-slate-900">
                          {formatLKR(s.totalAmount)}
                          {bal > 0 && <div className="text-[11px] font-medium text-amber-700">Credit {formatLKR(bal)}</div>}
                        </td>
                        <td className="px-4 py-3">
                          <Badge cls={STATUS_CLS[s.status]}>{s.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button onClick={() => setReceipt(s)} className={btn('secondary', 'sm')}>
                            <Printer className="h-3.5 w-3.5" /> Print
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <InvoicePrintModal invoice={receipt} onClose={() => setReceipt(null)} />
    </>
  );
}

function NewSaleForm({
  customers,
  parts,
  cashiers,
  onClear,
  onSaved,
}: {
  customers: Customer[];
  parts: Part[];
  /** Active System Users with the Cashier role. */
  cashiers: string[];
  onClear: () => void;
  onSaved: () => void;
}) {
  const [customerId, setCustomerId] = useState(0);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  // Last cashier picked on this computer is selected again (if they are still a cashier).
  // (Read after mount: the form is rendered on the server too, where localStorage does not exist.)
  const [cashier, setCashier] = useState(cashiers.length === 1 ? cashiers[0] : '');
  useEffect(() => {
    const last = localStorage.getItem('partsSaleCashier') ?? '';
    if (cashiers.includes(last)) setCashier(last);
  }, [cashiers]);
  const [items, setItems] = useState<LineItem[]>([]);
  const [discount, setDiscount] = useState(0);
  const [paymentLines, setPaymentLines] = useState<PaymentLine[]>([]);
  const [credit, setCredit] = useState(0);
  const { pending, run } = useAction();

  const subtotal = calcItemsSubtotal(items);
  const net = Math.max(0, subtotal - discount);
  const paid = sumPayments(paymentLines);
  // Credit is only allowed for a registered customer.
  const creditNow = customerId ? credit : 0;
  const balanced = Math.round((paid + creditNow) * 100) === Math.round(net * 100);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            createPartsSale({
              customerId: customerId || undefined,
              name,
              phone,
              items,
              cashierName: cashier,
              discount,
              payments: paymentLines.filter((p) => p.amount > 0),
            }),
          onSaved,
        );
      }}
    >
      {/* Heading row: title on the left, cashier picker on the right. */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-3">
        <h3 className="text-base font-semibold text-slate-900">New Spare Parts Sale</h3>
        <div className="flex items-center gap-2">
          <label htmlFor="sale-cashier" className="text-xs font-medium whitespace-nowrap text-slate-600">
            Cashier Name
          </label>
          <select
            id="sale-cashier"
            value={cashier}
            onChange={(e) => {
              setCashier(e.target.value);
              localStorage.setItem('partsSaleCashier', e.target.value);
            }}
            className={`${inputCls} w-48 py-1.5`}
          >
            <option value="">Select cashier</option>
            {cashiers.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-4 p-6">
        {cashiers.length === 0 && (
          <p className="-mt-2 text-right text-[11px] text-slate-500">
            No cashiers yet — add a user with the Cashier role in{' '}
            <Link href="/settings/users" className="text-blue-600 hover:underline">
              Settings → System Users
            </Link>
            .
          </p>
        )}

        <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Customer Name</label>
              <CustomerNameInput
                customers={customers}
                name={name}
                customerId={customerId}
                onType={(v) => {
                  // Typing after picking a registered customer turns it back into a walk-in name.
                  setName(v);
                  if (customerId) {
                    setCustomerId(0);
                    setPhone('');
                    setCredit(0);
                  }
                }}
                onPick={(c) => {
                  setCustomerId(c.id);
                  setName(c.name);
                  setPhone(c.phone);
                }}
              />
            </div>
            <div>
              <label className={labelCls}>Phone</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                readOnly={!!customerId}
                maxLength={20}
                placeholder="Optional"
                className={`${inputCls} ${customerId ? 'bg-slate-100 text-slate-600' : ''}`}
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            {customerId ? (
              <span className="font-medium text-emerald-700">✓ Registered customer — credit is allowed.</span>
            ) : name.trim() ? (
              'Not a registered customer — sold as a walk-in (paid in full).'
            ) : (
              'Type a name to find a registered customer, or leave empty for a walk-in.'
            )}
          </p>
        </div>

        <LineItemsEditor parts={parts} items={items} onChange={setItems} editablePrices showStockAfterItems partsOnly />

        <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-[180px_1fr]">
          <div>
            <label className={labelCls}>Bill Discount (LKR)</label>
            <input
              type="number"
              min={0}
              max={subtotal}
              value={discount}
              onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))}
              className={inputCls}
            />
            <p className="mt-3 text-xs text-slate-500">Net Total</p>
            <p className="text-lg font-bold text-slate-900">{formatLKR(net)}</p>
          </div>
          <div>
            <label className={labelCls}>Payment</label>
            {customerId ? (
              <PaymentGrid due={net} lines={paymentLines} onChange={setPaymentLines} credit={credit} onCreditChange={setCredit} />
            ) : (
              <>
                <PaymentGrid due={net} lines={paymentLines} onChange={setPaymentLines} />
                <p className="mt-1 text-[11px] text-slate-500">Walk-in sales are paid in full. Pick a registered customer above to sell on credit.</p>
              </>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <button type="button" onClick={onClear} disabled={pending} className={btn('secondary')}>
            Clear
          </button>
          <button type="submit" disabled={pending || items.length === 0 || !balanced} className={btn('success')}>
            {pending ? 'Saving…' : 'Complete Sale'}
          </button>
        </div>
      </div>
    </form>
  );
}

/** One name box: typing lists matching registered customers (by name, phone or code); anything else is kept as a walk-in name. */
function CustomerNameInput({
  customers,
  name,
  customerId,
  onType,
  onPick,
}: {
  customers: Customer[];
  name: string;
  customerId: number;
  onType: (v: string) => void;
  onPick: (c: Customer) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const matches = useMemo(() => {
    const s = name.trim().toLowerCase();
    if (!s || customerId) return [];
    const digits = s.replace(/\D/g, '');
    return customers
      .filter(
        (c) => c.name.toLowerCase().includes(s) || c.code.toLowerCase().includes(s) || (digits.length >= 3 && c.phone.replace(/\D/g, '').includes(digits)),
      )
      .sort((a, b) => Number(!a.name.toLowerCase().startsWith(s)) - Number(!b.name.toLowerCase().startsWith(s)) || a.name.localeCompare(b.name))
      .slice(0, 8);
  }, [customers, name, customerId]);
  const show = open && matches.length > 0;
  const pick = (c: Customer) => {
    onPick(c);
    setOpen(false);
  };

  return (
    <div className="relative">
      <input
        value={name}
        onChange={(e) => {
          onType(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, matches.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault(); // pick the customer instead of submitting the sale
            pick(matches[active]);
          } else if (e.key === 'Escape') setOpen(false);
        }}
        maxLength={120}
        autoComplete="off"
        placeholder="Type a name — walk-in if left empty"
        className={`${inputCls} ${customerId ? 'border-emerald-300 bg-emerald-50/40' : ''}`}
      />
      {show && (
        <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          <li className="px-3 pt-1 pb-1.5 text-[10px] font-semibold tracking-wide text-slate-400 uppercase">Registered customers</li>
          {matches.map((c, i) => (
            <li key={c.id}>
              <button
                type="button"
                // mousedown (before the input's blur) so the click is not lost
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(c);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm ${i === active ? 'bg-blue-50' : ''}`}
              >
                <span className="truncate font-medium text-slate-900">{c.name}</span>
                <span className="shrink-0 text-xs text-slate-500">{c.phone}</span>
              </button>
            </li>
          ))}
          <li className="border-t border-slate-100 px-3 pt-1.5 pb-1 text-[11px] text-slate-500">Not listed? Keep typing — sold as a walk-in.</li>
        </ul>
      )}
    </div>
  );
}
