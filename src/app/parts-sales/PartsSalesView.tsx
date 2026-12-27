'use client';

import { BillDiscountInput } from '@/components/BillDiscountInput';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileDown,
  ImageIcon,
  LayoutGrid,
  ListChecks,
  Minus,
  PackageOpen,
  Plus,
  Printer,
  ReceiptText,
  ScanSearch,
  Search,
  ShoppingCart,
  TrendingUp,
  User,
  X,
} from 'lucide-react';
import { createPartsSale } from '@/actions/billing';
import { InvoicePrintModal, invoiceBalance } from '@/components/InvoicePrint';
import { PartForm } from '@/app/inventory/InventoryView';
import { downloadSalesPdf, downloadSoldPartsPdf, type PartRow } from './soldPartsPdf';
import { PaymentGrid, sumPayments } from '@/components/PaymentLines';
import { LineDiscountInput } from '@/components/LineDiscountInput';
import { InfoTip } from '@/components/InfoTip';
import { ManageBills } from './ManageBills';
import { Badge, EmptyRow, Modal, btn, cardCls, inputCls, theadRowCls, useAction } from '@/components/ui';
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
  const [tab, setTab] = useState<'new' | 'sold' | 'manage'>('new');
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

  const [start, end] = useMemo(
    () =>
      period === 'today'
        ? [today, today]
        : period === 'week'
          ? [isoDate(-6), today]
          : period === 'month'
            ? [`${month}-01`, today]
            : period === 'custom'
              ? [from, to]
              : ['', ''],
    [period, today, month, from, to],
  );

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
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
  }, [sales, q, start, end, status, cashierF, partF]);

  // Same filtered sales, shown "By sale" (one row per bill) or "By part" (quantity per part, for stock taking).
  const [view, setView] = useState<'sales' | 'parts'>('sales');
  const partRows = useMemo<PartRow[]>(() => {
    const byId = new Map(parts.map((p) => [p.id, p]));
    const rows = new Map<string, PartRow>();
    for (const sale of shown) {
      for (const it of sale.items) {
        if (partF && it.name !== partF) continue;
        const p = it.partId ? byId.get(it.partId) : undefined;
        const key = it.partId ? `p${it.partId}` : `n${it.name}`;
        const row = rows.get(key) ?? {
          key,
          name: p?.name ?? it.name,
          sku: p?.sku ?? '',
          category: p?.category ?? '',
          bills: 0,
          qty: 0,
          value: 0,
          stock: p ? p.stock : null,
        };
        row.bills += 1;
        row.qty += it.qty;
        row.value += Math.max(0, it.qty * it.unitPrice - (it.discount ?? 0));
        rows.set(key, row);
      }
    }
    return [...rows.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
  }, [shown, parts, partF]);
  const [pdfBusy, setPdfBusy] = useState(false);
  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      const note = [
        partF && `Part: ${partF}`,
        status !== 'all' && (status === 'paid' ? 'Paid only' : 'On credit'),
        cashierF && `Cashier: ${cashierF}`,
        q.trim() && `Search: "${q.trim()}"`,
      ]
        .filter(Boolean)
        .join('   |   ');
      const opts = {
        period: !start ? 'All dates' : start === end ? start : `${start} to ${end}`,
        filters: note,
        fileDate: !start ? today : start === end ? start : `${start}_to_${end}`,
      };
      if (view === 'parts') await downloadSoldPartsPdf(partRows, opts);
      else
        await downloadSalesPdf(
          shown.map((s) => ({
            invoiceNumber: s.invoiceNumber,
            date: s.date,
            cashier: s.cashierName ?? '',
            customer: s.customerPhone ? `${s.customerName} (${s.customerPhone})` : s.customerName,
            parts: s.items.map((it) => `${it.qty} x ${it.name}`),
            total: s.totalAmount,
            balance: invoiceBalance(s),
            status: s.status,
          })),
          opts,
        );
    } finally {
      setPdfBusy(false);
    }
  };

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

  return (
    <>
      {/* Tabs with today's / this month's figures beside them (same on every tab). */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-fit gap-1 rounded-xl border border-slate-200 bg-white p-1">
          {(
            [
              ['new', 'New Sale', ShoppingCart],
              ['sold', `Sold Parts (${sales.length})`, ListChecks],
              ['manage', 'Manage Bill', ReceiptText],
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
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-500">
            <TrendingUp className="h-3.5 w-3.5 text-emerald-600" /> Today <b className="text-slate-900">{formatLKR(stats.todayTotal)}</b> · {stats.todayUnits}{' '}
            parts
          </span>
          <span className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-500">
            <PackageOpen className="h-3.5 w-3.5 text-blue-600" /> This month <b className="text-slate-900">{formatLKR(stats.monthTotal)}</b> ·{' '}
            {stats.monthUnits} parts
          </span>
        </div>
      </div>

      {tab === 'new' && (
        // POS layout: cart on the left, product grid on the right.
        <div>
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
              <div className="relative w-full sm:w-auto">
                <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Sale #, customer, phone, part…"
                  className={`${inputCls} w-full py-1.5 pl-8 text-xs sm:w-64`}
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
              <select
                value={view}
                onChange={(e) => setView(e.target.value as typeof view)}
                className={`${filterCls} font-medium ${view === 'parts' ? 'border-blue-400 text-blue-700' : ''}`}
                title="Show"
              >
                <option value="sales">By sale</option>
                <option value="parts">By part (qty)</option>
              </select>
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
              <button type="button" onClick={downloadPdf} disabled={pdfBusy} className={`${btn('primary', 'sm')} sm:ml-auto`}>
                <FileDown className="h-3.5 w-3.5" /> {pdfBusy ? 'Preparing…' : 'Download PDF'}
              </button>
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

          {view === 'parts' && (
            <div className={`${cardCls} overflow-hidden`}>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className={theadRowCls}>
                      <th className="px-4 py-3">#</th>
                      <th className="px-4 py-3">Part</th>
                      <th className="px-4 py-3">SKU</th>
                      <th className="px-4 py-3 text-right">Bills</th>
                      <th className="px-4 py-3 text-right">Qty Sold</th>
                      <th className="px-4 py-3 text-right">Value</th>
                      <th className="px-4 py-3 text-right">Stock Now</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {partRows.length === 0 && <EmptyRow colSpan={7}>{filtered ? 'No parts sold for these filters.' : 'No parts sold yet.'}</EmptyRow>}
                    {partRows.map((r, i) => (
                      <tr key={r.key} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 text-xs text-slate-400">{i + 1}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900">{r.name}</div>
                          {r.category && <div className="text-[11px] text-slate-400">{r.category}</div>}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-600">{r.sku || '—'}</td>
                        <td className="px-4 py-2.5 text-right text-slate-600">{r.bills}</td>
                        <td className="px-4 py-2.5 text-right font-bold text-slate-900">{r.qty}</td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap text-slate-700">{formatLKR(r.value)}</td>
                        <td className={`px-4 py-2.5 text-right font-medium ${r.stock != null && r.stock <= 0 ? 'text-rose-600' : 'text-slate-700'}`}>
                          {r.stock ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {partRows.length > 0 && (
                    <tfoot>
                      <tr className="border-t-2 border-slate-200 bg-slate-50 text-sm font-semibold">
                        <td className="px-4 py-2.5" colSpan={3}>
                          Total · {partRows.length} parts
                        </td>
                        <td className="px-4 py-2.5 text-right">{shown.length}</td>
                        <td className="px-4 py-2.5 text-right">{partRows.reduce((s, r) => s + r.qty, 0)}</td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatLKR(partRows.reduce((s, r) => s + r.value, 0))}</td>
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          <div className={`${cardCls} overflow-hidden ${view === 'parts' ? 'hidden' : ''}`}>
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

      {tab === 'manage' && <ManageBills sales={sales} parts={parts} cashiers={cashiers} onPrint={setReceipt} />}

      <InvoicePrintModal invoice={receipt} onClose={() => setReceipt(null)} />
    </>
  );
}

/** Point-of-sale screen: cart on the left, tap-to-add product grid on the right. */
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
  const picked = customerId ? customers.find((c) => c.id === customerId) : undefined;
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
  const [search, setSearch] = useState('');
  // The product search box keeps the cursor: on opening, and again after a product tile is tapped, so the next scan or search goes straight in.
  const searchRef = useRef<HTMLInputElement>(null);
  const [addPartOpen, setAddPartOpen] = useState(false);
  const closeAddPart = () => {
    setAddPartOpen(false);
    searchRef.current?.focus();
  };
  useEffect(() => searchRef.current?.focus(), []);
  const [category, setCategory] = useState('');
  const { pending, run } = useAction();

  const partById = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  const categories = useMemo(() => [...new Set(parts.map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [parts]);
  const inCart = useMemo(() => {
    const m = new Map<number, number>();
    for (const it of items) if (it.partId) m.set(it.partId, (m.get(it.partId) ?? 0) + it.qty);
    return m;
  }, [items]);
  const products = useMemo(() => {
    const s = search.trim().toLowerCase();
    return parts
      .filter((p) => (!category || p.category === category) && (!s || p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [parts, search, category]);

  const subtotal = calcItemsSubtotal(items);
  const net = Math.max(0, subtotal - discount);
  const paid = sumPayments(paymentLines);
  // Credit is only allowed for a registered customer.
  const creditNow = customerId ? credit : 0;
  const balanced = Math.round((paid + creditNow) * 100) === Math.round(net * 100);
  const units = items.reduce((u, it) => u + it.qty, 0);
  const overStock = items.some((it) => it.partId && it.qty > (partById.get(it.partId)?.stock ?? 0));

  /** Adds one of the part, or one more if it is already in the cart. */
  const addPart = (p: Part) => {
    if ((inCart.get(p.id) ?? 0) >= p.stock) return;
    const at = items.findIndex((it) => it.partId === p.id);
    setItems(
      at >= 0
        ? items.map((it, i) => (i === at ? { ...it, qty: it.qty + 1 } : it))
        : [...items, { type: 'part', partId: p.id, name: p.name, qty: 1, unitPrice: p.sellingPrice }],
    );
  };
  // Keeps each line's discount within its (possibly changed) qty × price.
  const setLine = (idx: number, patch: Partial<LineItem>) =>
    setItems((list) =>
      list.map((it, i) => {
        if (i !== idx) return it;
        const next = { ...it, ...patch };
        return { ...next, discount: Math.min(Number(next.discount) || 0, next.qty * next.unitPrice) };
      }),
    );

  return (
    <>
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
        // On wide screens the whole sale fits one screen: only the cart and the product grid scroll, inside their own boxes.
        className="grid grid-cols-1 gap-4 xl:h-[calc(100vh-11.5rem)] xl:min-h-[560px] xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]"
      >
        {/* ------------------------------------------------ cart */}
        <div className={`${cardCls} flex min-h-0 flex-col`}>
          {/* Row 1: customer, phone, cashier. Row 2: product search + shortcut to add a new part. */}
          <div className="grid grid-cols-1 gap-2 border-b border-slate-200 p-3 md:grid-cols-[minmax(0,1fr)_11rem_auto]">
            <div className="flex items-stretch">
              <span className="flex items-center rounded-l-lg border border-r-0 border-slate-300 bg-slate-50 px-2.5 text-slate-500" title="Customer">
                <User className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1 [&_input]:rounded-l-none">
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
            </div>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              readOnly={!!customerId}
              maxLength={20}
              inputMode="tel"
              placeholder="Phone (optional)"
              title={customerId ? 'Registered customer — credit allowed' : 'Walk-in customer (paid in full)'}
              className={`${inputCls} ${customerId ? 'border-emerald-300 bg-emerald-50/40 text-slate-600' : ''}`}
            />
            <select
              value={cashier}
              onChange={(e) => {
                setCashier(e.target.value);
                localStorage.setItem('partsSaleCashier', e.target.value);
              }}
              title="Cashier Name"
              className={`${inputCls} md:w-40`}
            >
              <option value="">Select cashier</option>
              {cashiers.map((c) => (
                <option key={c} value={c}>
                  Cashier: {c}
                </option>
              ))}
            </select>
            {picked && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-1.5 text-xs text-emerald-900 md:col-span-3">
                <strong className="text-emerald-800">Registered customer</strong>
                <span className="font-mono">{picked.code}</span>
                {picked.nic && <span>ID No: <span className="font-mono">{picked.nic}</span></span>}
                <span>{picked.phone}</span>
                {picked.address && <span className="truncate">{picked.address}</span>}
              </div>
            )}
            <div className="flex flex-col gap-2 sm:flex-row md:col-span-3">
              <div className="relative min-w-0 flex-1">
                <ScanSearch className="absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter (or a barcode scanner) adds the exact SKU match, or the only product found.
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    const s = search.trim().toLowerCase();
                    const hit = parts.find((p) => p.sku.toLowerCase() === s) ?? (products.length === 1 ? products[0] : undefined);
                    if (hit) {
                      addPart(hit);
                      setSearch('');
                    }
                  }}
                  autoComplete="off"
                  ref={searchRef}
                  placeholder="Product name / SKU / scan bar code"
                  className={`${inputCls} pl-9`}
                />
              </div>
              {/* Opens the Add New Spare Part form here (the cart is kept); the new part appears in the tiles after saving. */}
              <button type="button" onClick={() => setAddPartOpen(true)} className={`${btn('primary')} justify-center whitespace-nowrap`}>
                <Plus className="h-4 w-4" /> Add New Part
              </button>
            </div>
            {(customerId > 0 || cashiers.length === 0) && (
              <div className="flex flex-wrap items-center gap-x-3 text-[11px] md:col-span-3">
                {customerId > 0 && <span className="font-medium text-emerald-700">✓ Registered customer — credit allowed</span>}
                {cashiers.length === 0 && (
                  <span className="text-slate-500">
                    No cashiers yet —{' '}
                    <Link href="/settings/users" className="text-blue-600 hover:underline">
                      add one in Settings
                    </Link>
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Cart: scrolls on its own. Columns from tablet width up; on phones each line stacks (name on top, qty / price / subtotal below). */}
          <div className="max-h-[55vh] min-h-[160px] flex-1 overflow-y-auto xl:max-h-none">
            <div className="sticky top-0 z-10 hidden grid-cols-[minmax(0,1fr)_7rem_6.5rem_8rem_6.5rem_2rem] gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold tracking-wide text-slate-500 uppercase sm:grid">
              <span>Item</span>
              <span>Qty</span>
              <span className="text-right">Unit Price</span>
              <span className="text-right" title="Tick % to enter a line discount as a percentage">
                Discount (Rs. / %)
              </span>
              <span className="text-right">Subtotal</span>
              <span />
            </div>
            {items.length === 0 && <p className="px-3 py-10 text-center text-xs text-slate-400">No parts yet — search above or tap a product.</p>}
            <div className="divide-y divide-slate-100">
              {items.map((it, idx) => {
                const p = it.partId ? partById.get(it.partId) : undefined;
                const stock = p?.stock ?? 0;
                const over = it.qty > stock;
                return (
                  <div
                    key={`${it.partId}-${idx}`}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 px-3 py-2 text-sm odd:bg-slate-50/50 sm:grid-cols-[minmax(0,1fr)_7rem_6.5rem_8rem_6.5rem_2rem] sm:py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="leading-tight font-medium text-blue-700">{it.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {p && <span className="text-blue-500">{p.sku}</span>} · {stock} in stock
                      </div>
                    </div>
                    {/* Remove: top-right on phones, last column from tablet up */}
                    <button
                      type="button"
                      onClick={() => setItems(items.filter((_, i) => i !== idx))}
                      className="justify-self-end rounded p-1.5 text-rose-500 hover:bg-rose-50 sm:order-last"
                      aria-label={`Remove ${it.name}`}
                    >
                      <X className="h-4 w-4" strokeWidth={3} />
                    </button>
                    <div className="col-span-2 flex items-center justify-between gap-2 sm:contents">
                      <div>
                        <div className="flex w-28 items-stretch">
                          <button
                            type="button"
                            onClick={() => setLine(idx, { qty: Math.max(1, it.qty - 1) })}
                            disabled={it.qty <= 1}
                            className="rounded-l-lg border border-slate-300 px-2 text-rose-600 hover:bg-rose-50 disabled:opacity-40 sm:px-1.5"
                            aria-label="One less"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            step={1}
                            value={it.qty}
                            onChange={(e) => setLine(idx, { qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
                            className={`w-full border-y px-1 py-1 text-center text-sm focus:outline-none sm:py-0.5 ${over ? 'border-rose-400 text-rose-600' : 'border-slate-300'}`}
                          />
                          <button
                            type="button"
                            onClick={() => setLine(idx, { qty: it.qty + 1 })}
                            disabled={it.qty >= stock}
                            className="rounded-r-lg border border-slate-300 px-2 text-emerald-600 hover:bg-emerald-50 disabled:opacity-40 sm:px-1.5"
                            aria-label="One more"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        {over && <p className="mt-0.5 text-[10px] font-semibold text-rose-600">Only {stock} available</p>}
                      </div>
                      <div className="flex items-center gap-1 sm:justify-end">
                        <span className="text-[11px] text-slate-400 sm:hidden">@</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="0.01"
                          value={it.unitPrice}
                          onChange={(e) => setLine(idx, { unitPrice: Math.max(0, Number(e.target.value) || 0) })}
                          aria-label="Unit price"
                          className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right text-sm focus:border-blue-500 focus:outline-none sm:py-0.5"
                        />
                      </div>
                      <LineDiscountInput
                        gross={it.qty * it.unitPrice}
                        discount={Number(it.discount) || 0}
                        onChange={(discount) => setLine(idx, { discount })}
                        inputCls="rounded-lg border border-slate-300 px-2 py-1 text-right text-sm focus:border-blue-500 focus:outline-none sm:py-0.5"
                      />
                      <div className="text-right font-semibold whitespace-nowrap text-slate-900">
                        {formatLKR(it.qty * it.unitPrice - (Number(it.discount) || 0))}
                        {!!it.discount && <div className="text-[10px] font-normal text-slate-400 line-through">{formatLKR(it.qty * it.unitPrice)}</div>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-1 rounded-b-xl border-t border-slate-200 bg-slate-50 px-4 py-2.5">
            <span>
              <span className="font-semibold text-slate-700">Items:</span> <span className="font-bold text-slate-900">{units}</span>
            </span>
            <span>
              <span className="font-semibold text-slate-700">Total:</span> <span className="font-bold text-slate-900">{formatLKR(subtotal)}</span>
            </span>
          </div>
        </div>

        {/* ------------------------------------------------ products + checkout */}
        {/* Phones: stacked. Tablets: products and checkout side by side under the cart. Desktop: one column beside the cart. */}
        <div className="flex min-h-0 flex-col gap-3 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,21rem)] md:items-start xl:flex">
          <div className="flex items-center gap-2 md:col-span-2">
            <span className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-blue-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm">
              <LayoutGrid className="h-4 w-4" /> Category
            </span>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${inputCls} flex-1`}>
              <option value="">All categories ({parts.length})</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c} ({parts.filter((p) => p.category === c).length})
                </option>
              ))}
            </select>
          </div>

          {/* Product grid: scrolls on its own */}
          <div className="max-h-[50vh] min-h-[150px] flex-1 overflow-y-auto pr-1 md:max-h-[460px] xl:max-h-none">
            {products.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-white py-10 text-center text-xs text-slate-400">No products match.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                {products.map((p) => {
                  const added = inCart.get(p.id) ?? 0;
                  const left = p.stock - added;
                  const out = left <= 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        addPart(p);
                        searchRef.current?.focus();
                      }}
                      disabled={out}
                      title={out ? (p.stock <= 0 ? 'Out of stock' : 'All stock already in the cart') : `Add ${p.name} — ${formatLKR(p.sellingPrice)}`}
                      className={`relative flex flex-col items-center rounded-xl border bg-white px-2 py-2 text-center shadow-xs transition ${
                        out ? 'cursor-not-allowed border-slate-200 opacity-50' : 'border-slate-200 hover:border-blue-400 hover:shadow-md'
                      } ${added ? 'ring-2 ring-blue-500' : ''}`}
                    >
                      {added > 0 && <span className="absolute top-1 right-1 rounded-full bg-blue-600 px-1.5 text-[10px] font-bold text-white">{added}</span>}
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-400">
                        <ImageIcon className="h-4 w-4" />
                      </span>
                      <span className="mt-1 line-clamp-2 text-[11px] leading-tight font-medium text-slate-700 uppercase">{p.name}</span>
                      <span className="text-[10px] text-slate-500">({p.sku})</span>
                      <span className="text-[11px] font-semibold text-slate-800">{formatLKR(p.sellingPrice)}</span>
                      <span className={`text-[10px] ${left <= 0 ? 'font-semibold text-rose-600' : 'text-emerald-700'}`}>
                        {p.stock <= 0 ? 'Out of stock' : `${Math.max(0, left)} in stock`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Checkout */}
          <div className={`${cardCls} space-y-2.5 p-3`}>
            <div className="flex items-end gap-3">
              <div className="w-44">
                <BillDiscountInput
                  subtotal={subtotal}
                  discount={discount}
                  onChange={setDiscount}
                  inputClassName="py-1.5"
                  labelClassName="mb-1 block text-xs font-medium text-slate-600"
                />
              </div>
              <div className="ml-auto text-right">
                <p className="flex items-center justify-end gap-1 text-xs text-slate-500">
                  Net Total
                  {!customerId && <InfoTip>Walk-in sales are paid in full. Pick a registered customer to sell on credit.</InfoTip>}
                </p>
                <p className="text-xl leading-tight font-bold text-slate-900">{formatLKR(net)}</p>
              </div>
            </div>
            {customerId ? (
              <PaymentGrid due={net} lines={paymentLines} onChange={setPaymentLines} credit={credit} onCreditChange={setCredit} />
            ) : (
              <PaymentGrid due={net} lines={paymentLines} onChange={setPaymentLines} />
            )}
            <div className="flex gap-2">
              <button type="button" onClick={onClear} disabled={pending} className={btn('secondary')}>
                Clear
              </button>
              <button type="submit" disabled={pending || items.length === 0 || overStock || !balanced} className={`${btn('success')} flex-1 justify-center`}>
                {pending ? 'Saving…' : `Complete Sale · ${formatLKR(net)}`}
              </button>
            </div>
          </div>
        </div>
      </form>
      {/* Outside the sale <form> so saving the part never submits the sale. */}
      <Modal open={addPartOpen} onClose={closeAddPart} title="Add New Spare Part">
        {addPartOpen && <PartForm part={null} onClose={closeAddPart} />}
      </Modal>
    </>
  );
}

/** Letters and digits only, lower-case: "1990 1234 567v" finds NIC 199012345 67V, "cus0001" finds CUS-0001. */
const idKey = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** The one registered customer whose ID (NIC) number or customer code is exactly what was typed, if any. */
function exactIdMatch(customers: Customer[], typed: string): Customer | undefined {
  const k = idKey(typed);
  if (k.length < 3) return undefined;
  const hits = customers.filter((c) => idKey(c.nic) === k || idKey(c.code) === k);
  return hits.length === 1 ? hits[0] : undefined;
}

/**
 * One name box: typing lists matching registered customers (by name, phone, customer code or ID (NIC) number); anything
 * else is kept as a walk-in name. An exact ID number or code is picked even if the list is not used (Enter, Tab, scan).
 */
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
    const key = idKey(s);
    const exact = (c: Customer) => !!key && (idKey(c.nic) === key || idKey(c.code) === key);
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(s) ||
          (key && idKey(c.code).includes(key)) ||
          (key.length >= 3 && idKey(c.nic).includes(key)) ||
          (digits.length >= 3 && c.phone.replace(/\D/g, '').includes(digits)),
      )
      // Exact ID number / code first, then names starting with what was typed.
      .sort(
        (a, b) =>
          Number(!exact(a)) - Number(!exact(b)) ||
          Number(!a.name.toLowerCase().startsWith(s)) - Number(!b.name.toLowerCase().startsWith(s)) ||
          a.name.localeCompare(b.name),
      )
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
        onBlur={() => {
          setOpen(false);
          // Left the box with a full ID number / code typed: use that customer instead of a walk-in named "1990…".
          const hit = !customerId && exactIdMatch(customers, name);
          if (hit) onPick(hit);
        }}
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
        placeholder="Name, phone or ID number — walk-in if left empty"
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
                <span className="min-w-0">
                  <span className="block truncate font-medium text-slate-900">{c.name}</span>
                  <span className="block truncate text-[11px] text-slate-500">
                    {c.code}
                    {c.nic && <> · ID {c.nic}</>}
                  </span>
                </span>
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
