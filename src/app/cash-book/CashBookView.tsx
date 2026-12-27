'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  FileText,
  HandCoins,
  Plus,
  Printer,
  Receipt,
  Trash2,
  Wallet,
} from 'lucide-react';
import { addExpense, deleteExpense, handOverCash, setExpenseStatus } from '@/actions/expenses';
import { addBankEntry } from '@/actions/bank';
import { PayStatusSelect } from '@/components/PayStatusSelect';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import type { CashMovement } from '@/lib/data';
import { formatLKR, isoDate } from '@/lib/format';
import { downloadCsv } from '@/lib/csv';
import { downloadTablePdf } from '@/lib/tablePdf';
import { ALLOWANCES_CATEGORY, findCashCategory, type Bank, type CashCategory, type Expense, type PurchaseInvoice } from '@/lib/types';
import { useCan } from '@/components/Permissions';
import { InfoTip } from '@/components/InfoTip';
import { AllowancePaymentForm } from '@/components/AllowancePaymentForm';
import { SalaryAdvancePaymentForm } from '@/components/SalaryAdvancePaymentForm';
import { SupplierPaymentEntryForm } from '@/components/SupplierPaymentEntryForm';
import { SupplierBreakdownModal, SupplierChip, SupplierSubLedgerModal } from '@/components/SupplierSubLedger';
import { SUPPLIER_PAYMENT_CATEGORY, groupBySupplier } from '@/lib/supplier-accounts';

type Tab = 'cash' | 'due';

const CATEGORY_CLS: Record<string, string> = {
  Expense: 'border-rose-200 bg-rose-50 text-rose-700',
  'Bank Deposit': 'border-blue-200 bg-blue-50 text-blue-700',
  'Supplier Payment': 'border-amber-200 bg-amber-50 text-amber-800',
  'Cash In / Top-up': 'border-emerald-200 bg-emerald-50 text-emerald-700',
  'Customer Payment': 'border-emerald-200 bg-emerald-50 text-emerald-700',
  'Salary Advance': 'border-violet-200 bg-violet-50 text-violet-700',
  'Salary Payment': 'border-violet-200 bg-violet-50 text-violet-700',
  'Cash Handover': 'border-blue-200 bg-blue-50 text-blue-700',
  Other: 'border-slate-200 bg-slate-50 text-slate-600',
};

/** One cash movement on the day (Cash In / Out tab). */
/** Filter dropdowns: compact, not full width. */
const filterSelCls = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none sm:w-56';
const exportBtnCls =
  'inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50';

type Entry = {
  key: string;
  date: string;
  description: string;
  category: string;
  subcategory?: string | null;
  cashIn: number;
  cashOut: number;
  expenseId?: number;
  /** Supplier payments: who was paid (opens the supplier sub-ledger). */
  supplierId?: number;
  supplierName?: string;
};

export function CashBookView({
  from,
  date,
  opening,
  expenses,
  purchases,
  categories,
  movements,
  banks,
}: {
  /** First day shown (YYYY-MM-DD). */
  from: string;
  /** Last day shown (YYYY-MM-DD); same as `from` for a single day. */
  date: string;
  /** Cash in hand at the start of `from`. */
  opening: number;
  expenses: Expense[];
  purchases: PurchaseInvoice[];
  /** Settings → Cash Categories. */
  categories: CashCategory[];
  /** Cash customer payments, salary advances and salaries paid (added automatically). */
  movements: CashMovement[];
  /** Bank Ledger accounts — the "Bank Ledger" category deposits cash into one of them. */
  banks: Bank[];
}) {
  const cashCategory = (name: string) => findCashCategory(categories, name);
  // Known names keep their colour; new categories: green = cash in, red = expense, grey = other cash out.
  const categoryCls = (name: string) => {
    const c = cashCategory(name);
    return CATEGORY_CLS[name] ?? (c.flow === 'in' ? CATEGORY_CLS['Cash In / Top-up'] : c.isExpense ? CATEGORY_CLS.Expense : CATEGORY_CLS.Other);
  };
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('cash');
  const [addOpen, setAddOpen] = useState(false);
  // Bumped after saving (or Cancel) to give the inline entry form a fresh, empty state.
  const [entryKey, setEntryKey] = useState(0);
  const [handOpen, setHandOpen] = useState(false);
  const [byOpen, setByOpen] = useState(false);
  const [subSupplier, setSubSupplier] = useState<number | null>(null);
  const { pending, run } = useAction();
  const can = useCan();
  const today = isoDate();
  // Inside the From–To range shown.
  const onDay = (d: string | null) => !!d && d >= from && d <= date;

  // Every cash movement on the day, by the date the cash actually moved.
  const entries = useMemo<Entry[]>(() => {
    const list: Entry[] = [];
    for (const e of expenses) {
      const cat = cashCategory(e.category);
      const inOut = (amount: number) => (cat.flow === 'in' ? { cashIn: amount, cashOut: 0 } : { cashIn: 0, cashOut: amount });
      if (e.payType === 'Cash' && onDay(e.date))
        list.push({
          key: `e${e.id}`,
          date: e.date,
          description: e.description,
          category: cat.name,
          subcategory: e.subcategory,
          ...inOut(e.amount),
          expenseId: e.id,
        });
      if (e.payType === 'Due' && e.status === 'Done' && onDay(e.paidDate))
        list.push({
          key: `d${e.id}`,
          date: e.paidDate!,
          description: `${e.description} (due payment settled)`,
          category: cat.name,
          subcategory: e.subcategory,
          ...inOut(e.amount),
        });
    }
    // Supplier payments (cash only, on the day paid) come in with `movements`.
    list.push(...movements.filter((m) => onDay(m.date)));
    return list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenses, purchases, movements, from, date, categories]);

  const due = expenses.filter((e) => e.payType === 'Due');

  // Category → Sub category filter (Cash In / Out and Due Payments). Balances always use every entry.
  const [catF, setCatF] = useState('');
  const [subF, setSubF] = useState('');
  const catOptions = useMemo(
    () =>
      [...new Set([...categories.map((c) => c.name), ...entries.map((e) => e.category), ...due.map((e) => cashCategory(e.category).name)])].sort((a, b) =>
        a.localeCompare(b),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [categories, entries, expenses],
  );
  const subOptions = useMemo(() => {
    if (!catF) return [];
    const fromSettings = categories.find((c) => c.name === catF)?.subcategories.map((s) => s.name) ?? [];
    const used = [...entries, ...due.map((e) => ({ category: cashCategory(e.category).name, subcategory: e.subcategory }))]
      .filter((e) => e.category === catF && e.subcategory)
      .map((e) => e.subcategory!);
    return [...new Set([...fromSettings, ...used])].sort((a, b) => a.localeCompare(b));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catF, categories, entries, expenses]);
  const matches = (category: string, subcategory?: string | null) => (!catF || category === catF) && (!subF || subcategory === subF);
  const shownEntries = entries.filter((e) => matches(e.category, e.subcategory));
  const shownDue = due.filter((e) => matches(cashCategory(e.category).name, e.subcategory));
  const filterOn = !!catF;
  const sum = (list: Entry[], k: 'cashIn' | 'cashOut') => list.reduce((s, e) => s + e[k], 0);

  const totals = {
    cashIn: sum(entries, 'cashIn'),
    cashOut: sum(entries, 'cashOut'),
    expenses: sum(
      entries.filter((e) => cashCategory(e.category).isExpense),
      'cashOut',
    ),
    suppliers: sum(
      entries.filter((e) => e.category === 'Supplier Payment'),
      'cashOut',
    ),
    deposits: sum(
      entries.filter((e) => e.category === 'Bank Deposit'),
      'cashOut',
    ),
    dueOpen: due.filter((e) => e.status !== 'Done').reduce((s, e) => s + e.amount, 0),
    dueOpenCount: due.filter((e) => e.status !== 'Done').length,
  };

  const closing = opening + totals.cashIn - totals.cashOut;
  const single = from === date;
  const dayName = single ? (date === today ? 'today' : date) : `${from} to ${date}`;

  /** The list on screen (with the category filter), for CSV / PDF / print. */
  const exportData = () => {
    const period = single ? date : `${from} to ${date}`;
    const filter = catF ? `Category: ${catF}${subF ? ` > ${subF}` : ''}` : '';
    const catText = (c: string, s?: string | null) => (s ? `${c} > ${s}` : c);
    const amt = (n: number) => (n ? n.toFixed(2) : '');
    if (tab === 'due') {
      return {
        name: `due-payments_${from}_${date}`,
        title: 'Cash Ledger - Due Payments',
        subtitle: [`Period: ${period}`, filter].filter(Boolean).join('   |   '),
        columns: [
          { label: 'Added', w: 13 },
          { label: 'Description', w: 30 },
          { label: 'Category', w: 22 },
          { label: 'Due Date', w: 13 },
          { label: 'Amount', w: 13, right: true },
          { label: 'Status', w: 12 },
        ],
        rows: shownDue.map((e) => [
          e.date,
          e.description,
          catText(e.category, e.subcategory),
          e.dueDate ?? '',
          e.amount.toFixed(2),
          e.status + (e.paidDate ? ` (paid ${e.paidDate})` : ''),
        ]),
        summary: [['Total', formatLKR(shownDue.reduce((s, e) => s + e.amount, 0))]] as [string, string][],
      };
    }
    return {
      name: `cash-ledger_${from}_${date}`,
      title: 'Cash Ledger',
      subtitle: [`Period: ${period}`, filter].filter(Boolean).join('   |   '),
      columns: [
        { label: 'Date', w: 13 },
        { label: 'Description', w: 34 },
        { label: 'Category', w: 25 },
        { label: 'Cash In', w: 14, right: true },
        { label: 'Cash Out', w: 14, right: true },
      ],
      rows: shownEntries.map((e) => [e.date, e.description, catText(e.category, e.subcategory), amt(e.cashIn), amt(e.cashOut)]),
      summary: [
        ...(filterOn
          ? ([
              ['Filtered cash in', formatLKR(sum(shownEntries, 'cashIn'))],
              ['Filtered cash out', formatLKR(sum(shownEntries, 'cashOut'))],
            ] as [string, string][])
          : []),
        ['Opening balance', formatLKR(opening)],
        ['Total cash in', formatLKR(totals.cashIn)],
        ['Total cash out', formatLKR(totals.cashOut)],
        ['Closing balance (cash in hand)', formatLKR(closing)],
      ] as [string, string][],
    };
  };
  const exportCsv = () => {
    const d = exportData();
    downloadCsv(`${d.name}.csv`, [[d.title], [d.subtitle], [], d.columns.map((c) => c.label), ...d.rows, [], ...d.summary]);
  };
  const exportPdf = (print = false) => {
    const d = exportData();
    void downloadTablePdf({ title: d.title, subtitle: d.subtitle, columns: d.columns, rows: d.rows, summary: d.summary, filename: `${d.name}.pdf`, print });
  };
  const addDays = (d: string, days: number) => {
    const x = new Date(`${d}T00:00:00Z`);
    x.setUTCDate(x.getUTCDate() + days);
    return x.toISOString().slice(0, 10);
  };
  // Length of the range in days (1 for a single day); the arrows move the whole range by it.
  const span = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
  const goRange = (f: string, t: string) => {
    if (f > t) [f, t] = [t, f];
    router.push(f === t ? (t === today ? '/cash-book' : `/cash-book?date=${t}`) : `/cash-book?from=${f}&to=${t}`);
  };
  const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
  const quick = (key: string) => {
    if (key === 'today') goRange(today, today);
    if (key === 'yesterday') goRange(addDays(today, -1), addDays(today, -1));
    if (key === 'week') goRange(addDays(today, -6), today);
    if (key === 'month') goRange(monthStart(today), today);
    if (key === 'lastmonth') goRange(monthStart(addDays(monthStart(today), -1)), addDays(monthStart(today), -1));
  };

  // Compact figures (same style as Parts Sales): icon, label, amount, short note. Full note on hover; click opens the related tab.
  const card = (label: string, value: string, sub: string, Icon: typeof Receipt, tone: string, onClick?: () => void, showSub = true) => (
    <button
      type="button"
      onClick={onClick}
      title={`${label}: ${value} — ${sub}`}
      className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-left text-sm text-slate-500 shadow-xs transition-colors hover:border-slate-300 hover:bg-slate-50"
    >
      <Icon className={`h-4 w-4 ${tone}`} /> {label} <b className="text-base text-slate-900">{value}</b>
      {showSub && <span className="text-slate-400">· {sub}</span>}
    </button>
  );

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'cash', label: 'Cash In / Out', count: entries.length },
    { key: 'due', label: 'Due Payments', count: totals.dueOpenCount },
  ];

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {card(
          'Opening Balance',
          formatLKR(opening),
          `Cash in hand at the start of ${from === today ? 'today' : from}`,
          Wallet,
          'text-slate-600',
          () => setTab('cash'),
          false,
        )}
        {card('Cash In', formatLKR(totals.cashIn), `Received ${dayName}`, ArrowUpCircle, 'text-emerald-600', () => setTab('cash'), false)}
        {card(
          'Cash Out',
          formatLKR(totals.cashOut),
          `Expenses ${formatLKR(totals.expenses)} • Suppliers ${formatLKR(totals.suppliers)} • Bank ${formatLKR(totals.deposits)}`,
          ArrowDownCircle,
          'text-rose-600',
          () => setTab('cash'),
          false,
        )}
        {card(
          'Closing Balance',
          formatLKR(closing),
          `Cash in hand at the end of ${date === today ? 'today' : date}`,
          Wallet,
          closing < 0 ? 'text-rose-600' : 'text-blue-600',
          () => setTab('cash'),
          false,
        )}
        {card('Due Payments', formatLKR(totals.dueOpen), `${totals.dueOpenCount} not done yet`, Clock, 'text-amber-600', () => setTab('due'), false)}
      </div>

      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center`}>
        <div className="flex flex-wrap items-center gap-2">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${tab === t.key ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
            >
              {t.label} ({t.count})
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 self-start lg:self-auto">
          {can('cashbook', 'add') && (
            <button
              onClick={() => setHandOpen(true)}
              disabled={closing <= 0}
              title={closing <= 0 ? 'No cash in hand to hand over' : 'Give all cash in hand to the owner'}
              className={btn('secondary')}
            >
              <HandCoins className="h-4 w-4" /> Hand Over Cash
            </button>
          )}
          {/* On Cash In / Out the entry form is already open on the left. */}
          {can('cashbook', 'add') && tab !== 'cash' && (
            <button onClick={() => setAddOpen(true)} className={btn('primary')}>
              <Plus className="h-4 w-4" /> Add Entry
            </button>
          )}
        </div>
      </div>

      {/* Cash In / Out: the entry form stays open on the left; the day's entries, filters and balances on the right. */}
      <div className={tab === 'cash' && can('cashbook', 'add') ? 'grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]' : ''}>
        {tab === 'cash' && can('cashbook', 'add') && (
          <div className={`${cardCls} overflow-hidden lg:sticky lg:top-4`}>
            <div className="border-b border-slate-200 px-5 py-3">
              <h3 className="text-base font-semibold text-slate-900">Add Cash Ledger Entry</h3>
            </div>
            <EntryForm
              key={entryKey}
              categories={categories}
              banks={banks}
              defaultDate={today}
              onClose={() => setEntryKey((k) => k + 1)}
              onAdded={(isDue) => {
                if (isDue) setTab('due');
              }}
            />
          </div>
        )}
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={catF}
              onChange={(e) => {
                setCatF(e.target.value);
                setSubF('');
              }}
              title="Category"
              className={`${filterSelCls} ${catF ? 'border-blue-400 text-blue-700' : ''}`}
            >
              <option value="">All categories</option>
              {catOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={subF}
              onChange={(e) => setSubF(e.target.value)}
              disabled={!catF || subOptions.length === 0}
              title={!catF ? 'Pick a category first' : 'Sub category'}
              className={`${filterSelCls} disabled:opacity-50 ${subF ? 'border-blue-400 text-blue-700' : ''}`}
            >
              <option value="">{!catF ? 'Sub category (pick a category)' : subOptions.length ? 'All sub categories' : 'No sub categories'}</option>
              {subOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            {/* Date range: From – To (one day when both are the same). Arrows move the whole range. */}
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                title={single ? 'Previous day' : `Previous ${span} days`}
                onClick={() => goRange(addDays(from, -span), addDays(date, -span))}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                type="date"
                value={from}
                max={date}
                title="From"
                onChange={(e) => e.target.value && goRange(e.target.value, date)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none"
              />
              <span className="px-0.5 text-xs text-slate-400">to</span>
              <input
                type="date"
                value={date}
                min={from}
                max={today}
                title="To"
                onChange={(e) => e.target.value && goRange(from, e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                title={single ? 'Next day' : `Next ${span} days`}
                disabled={date >= today}
                onClick={() => {
                  const t = addDays(date, span) > today ? today : addDays(date, span);
                  goRange(addDays(t, -(span - 1)), t);
                }}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <select
                value=""
                onChange={(e) => quick(e.target.value)}
                title="Quick range"
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none"
              >
                <option value="">Quick range…</option>
                <option value="today">Today</option>
                <option value="yesterday">Yesterday</option>
                <option value="week">Last 7 days</option>
                <option value="month">This month</option>
                <option value="lastmonth">Last month</option>
              </select>
            </div>
            {filterOn && (
              <button
                type="button"
                onClick={() => {
                  setCatF('');
                  setSubF('');
                }}
                className="text-xs font-medium text-blue-600 hover:underline"
              >
                Clear filter
              </button>
            )}
            <button
              type="button"
              onClick={() => setByOpen(true)}
              title="Cash paid to suppliers in this period, per supplier — click one for their sub-ledger"
              className={exportBtnCls}
            >
              By Supplier
            </button>
            {/* Export what is on screen (date range + category filter). */}
            <div className="flex gap-1.5 sm:ml-auto">
              <button type="button" onClick={exportCsv} title="Download as CSV (Excel)" className={exportBtnCls}>
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" /> CSV
              </button>
              <button type="button" onClick={() => exportPdf()} title="Download as PDF" className={exportBtnCls}>
                <FileText className="h-3.5 w-3.5 text-rose-600" /> PDF
              </button>
              <button type="button" onClick={() => exportPdf(true)} title="Print" className={exportBtnCls}>
                <Printer className="h-3.5 w-3.5 text-slate-600" /> Print
              </button>
            </div>
          </div>

          <div className={`${cardCls} overflow-hidden`}>
            <div className="overflow-x-auto">
              {tab === 'cash' && (
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className={theadRowCls}>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Description</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3 text-right">Cash In</th>
                      <th className="px-4 py-3 text-right">Cash Out</th>
                      <th className="w-10 px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {shownEntries.length === 0 && (
                      <EmptyRow colSpan={6}>{filterOn ? `No ${subF || catF} entries on ${dayName}.` : `No cash in or out on ${dayName}.`}</EmptyRow>
                    )}
                    {shownEntries.map((o) => (
                      <tr key={o.key} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 text-xs whitespace-nowrap text-slate-600">{o.date}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          {o.description}
                          {o.supplierId && o.supplierName && (
                            <div>
                              <SupplierChip name={o.supplierName} onOpen={() => setSubSupplier(o.supplierId!)} />
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge cls={categoryCls(o.category)}>{o.category}</Badge>
                          {o.subcategory && <div className="mt-0.5 text-[11px] text-slate-500">› {o.subcategory}</div>}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap text-emerald-700">{o.cashIn ? formatLKR(o.cashIn) : ''}</td>
                        <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap text-slate-900">{o.cashOut ? formatLKR(o.cashOut) : ''}</td>
                        <td className="px-4 py-2.5 text-right">
                          {o.expenseId && can('cashbook', 'delete') && (
                            <button
                              title="Delete"
                              disabled={pending}
                              onClick={() => confirm(`Delete "${o.description}"?`) && run(() => deleteExpense(o.expenseId!))}
                              className="text-rose-400 hover:text-rose-700"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
                    {filterOn && (
                      <tr className="bg-blue-50/60">
                        <td colSpan={3} className="px-4 py-2 text-right font-semibold text-blue-800">
                          {subF ? `${catF} › ${subF}` : catF} for {dayName}
                        </td>
                        <td className="px-4 py-2 text-right font-bold text-emerald-700">{formatLKR(sum(shownEntries, 'cashIn'))}</td>
                        <td className="px-4 py-2 text-right font-bold text-slate-900">{formatLKR(sum(shownEntries, 'cashOut'))}</td>
                        <td />
                      </tr>
                    )}
                    <tr>
                      <td colSpan={3} className="px-4 py-2 text-right text-slate-600">
                        Opening balance
                      </td>
                      <td colSpan={2} className="px-4 py-2 text-right font-semibold text-slate-900">
                        {formatLKR(opening)}
                      </td>
                      <td />
                    </tr>
                    <tr>
                      <td colSpan={3} className="px-4 py-2 text-right font-semibold text-slate-600">
                        Totals for {dayName}
                      </td>
                      <td className="px-4 py-2 text-right font-bold text-emerald-700">{formatLKR(totals.cashIn)}</td>
                      <td className="px-4 py-2 text-right font-bold text-slate-900">{formatLKR(totals.cashOut)}</td>
                      <td />
                    </tr>
                    <tr className="border-t border-slate-200">
                      <td colSpan={3} className="px-4 py-2.5 text-right font-bold text-slate-700">
                        Closing balance (cash in hand)
                      </td>
                      <td colSpan={2} className={`px-4 py-2.5 text-right text-base font-bold ${closing < 0 ? 'text-rose-600' : 'text-blue-700'}`}>
                        {formatLKR(closing)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              )}

              {tab === 'due' && (
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className={theadRowCls}>
                      <th className="px-4 py-3">Added</th>
                      <th className="px-4 py-3">Description</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3">Due Date</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="w-10 px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {shownDue.length === 0 && (
                      <EmptyRow colSpan={7}>{filterOn ? 'No due payments in this category.' : 'No due payments. Use “Add Entry” → Due Payment.'}</EmptyRow>
                    )}
                    {shownDue.map((e) => {
                      const overdue = e.status !== 'Done' && e.dueDate && e.dueDate < today;
                      return (
                        <tr key={e.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 text-xs whitespace-nowrap text-slate-600">{e.date}</td>
                          <td className="px-4 py-2.5 font-medium text-slate-900">{e.description}</td>
                          <td className="px-4 py-2.5">
                            <Badge cls={categoryCls(e.category)}>{e.category}</Badge>
                            {e.subcategory && <div className="mt-0.5 text-[11px] text-slate-500">› {e.subcategory}</div>}
                          </td>
                          <td className={`px-4 py-2.5 text-xs whitespace-nowrap ${overdue ? 'font-semibold text-rose-600' : 'text-slate-600'}`}>
                            {e.dueDate ?? '—'}
                            {overdue && ' (overdue)'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap text-slate-900">{formatLKR(e.amount)}</td>
                          <td className="px-4 py-2.5">
                            <PayStatusSelect
                              value={e.status}
                              disabled={pending || !can('cashbook', 'edit')}
                              onChange={(s) => run(() => setExpenseStatus(e.id, s))}
                            />
                            {e.paidDate && <div className="mt-1 text-[11px] text-slate-400">Paid {e.paidDate}</div>}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {can('cashbook', 'delete') && (
                              <button
                                title="Delete"
                                disabled={pending}
                                onClick={() => confirm(`Delete "${e.description}" (${formatLKR(e.amount)})?`) && run(() => deleteExpense(e.id))}
                                className="text-rose-400 hover:text-rose-700"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      </div>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Cash Ledger Entry" size="max-w-md">
        {addOpen && <EntryForm categories={categories} banks={banks} onClose={() => setAddOpen(false)} onAdded={(isDue) => setTab(isDue ? 'due' : 'cash')} />}
      </Modal>

      <Modal open={handOpen} onClose={() => setHandOpen(false)} title="Hand Over Cash to Owner" size="max-w-md">
        {handOpen && <HandOverForm date={date} amount={closing} onClose={() => setHandOpen(false)} onDone={() => setTab('cash')} />}
      </Modal>
      <SupplierBreakdownModal
        open={byOpen}
        onClose={() => setByOpen(false)}
        ledger="cash"
        period={dayName}
        groups={groupBySupplier(entries, (e) => ({ supplierId: e.supplierId ?? null, supplierName: e.supplierName ?? null, amount: e.cashOut }))}
        onPick={(id) => {
          setByOpen(false);
          setSubSupplier(id);
        }}
      />
      <SupplierSubLedgerModal supplierId={subSupplier} ledger="cash" onClose={() => setSubSupplier(null)} />
    </>
  );
}

function HandOverForm({ date, amount, onClose, onDone }: { date: string; amount: number; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const { pending, run } = useAction();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => handOverCash({ date, note }),
          () => {
            onDone();
            onClose();
          },
        );
      }}
      className="space-y-4 p-6"
    >
      <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-center">
        <p className="text-xs font-medium text-blue-700">Cash in hand ({date})</p>
        <p className="mt-1 text-2xl font-bold text-blue-900">{formatLKR(amount)}</p>
        <p className="mt-1 text-[11px] text-blue-700">After hand over, cash in hand will be Rs. 0.00</p>
      </div>
      <div>
        <label className={labelCls}>Note</label>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={150} rows={2} placeholder="Optional" className={inputCls} />
      </div>
      <ModalFooter onCancel={onClose} submitLabel={`Hand Over ${formatLKR(amount)}`} pending={pending} />
    </form>
  );
}

/** Category option that deposits the cash into a bank (Bank Ledger) instead of a plain Cash Ledger line. */
const BANK_LEDGER = '__bank_ledger__';
const STAFF_ALLOWANCE = '__staff_allowance__';
const STAFF_ADVANCE = '__staff_advance__';

function EntryForm({
  categories,
  banks,
  onClose,
  onAdded,
  defaultDate,
}: {
  categories: CashCategory[];
  banks: Bank[];
  onClose: () => void;
  onAdded: (isDue: boolean) => void;
  /** Pre-filled date; today if not given. */
  defaultDate?: string;
}) {
  const [category, setCategory] = useState<string>(() =>
    categories.some((c) => c.name === 'Expense')
      ? 'Expense'
      : (categories.find((c) => c.name !== 'Cash Handover' && c.name !== ALLOWANCES_CATEGORY)?.name ?? ''),
  );
  const [subcategory, setSubcategory] = useState('');
  const [payType, setPayType] = useState<'Cash' | 'Due'>('Cash');
  const [date, setDate] = useState(defaultDate ?? isoDate());
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const { pending, run } = useAction();
  const can = useCan();
  const [bankId, setBankId] = useState(banks[0]?.id ?? 0);
  const toBank = category === BANK_LEDGER;
  const toAllowance = category === STAFF_ALLOWANCE;
  const toAdvance = category === STAFF_ADVANCE;
  // Cash paid to a supplier is always posted to one of their bills (Purchases), so it is filed under that supplier.
  const toSupplier = category === SUPPLIER_PAYMENT_CATEGORY;

  const cat = findCashCategory(categories, category);
  // Only categories set as "can be due" (Settings → Cash Categories) offer Pay later.
  const canBeDue = !toBank && cat.flow === 'out' && cat.canBeDue;
  const isDue = canBeDue && payType === 'Due';

  const categoryField = (
    <div>
      <label className={labelCls}>
        Category *{' '}
        <InfoTip>
            {toAllowance
              ? "An employee's allowance — linked to their payroll month and deducted from that salary"
              : toAdvance
                ? "A salary advance paid in cash — recorded on the employee's payroll and taken off that month's salary"
                : toBank
                ? 'Cash out of the cash ledger into the bank below — the Bank Ledger goes up'
                : cat.flow === 'in'
                  ? 'Cash coming into the cash ledger'
                  : cat.isExpense
                    ? 'Cash out — counted as an expense'
                    : 'Cash out — not an expense'}
            <br />
            <a href="/settings/cash-categories" className="font-semibold text-blue-300 hover:underline">
              Manage categories
            </a>
        </InfoTip>
      </label>
      <select
        value={category}
        onChange={(e) => {
          setCategory(e.target.value);
          setSubcategory('');
        }}
        className={inputCls}
      >
        {categories
          // Allowances are only paid through "Staff Allowance", so each payment is linked to an employee's payroll month.
          .filter((c) => c.name !== 'Cash Handover' && c.name !== ALLOWANCES_CATEGORY)
          .map((c) => (
            <option key={c.id} value={c.name}>
              {c.name === SUPPLIER_PAYMENT_CATEGORY ? `${c.name} (pay a supplier's bill)` : `${c.name} ${c.flow === 'in' ? '(cash in)' : ''}`}
            </option>
          ))}
        {can('bank', 'add') && <option value={BANK_LEDGER}>Bank Ledger (deposit cash to a bank)</option>}
        {can('payroll', 'add') && <option value={STAFF_ALLOWANCE}>Staff Allowance (pay an employee)</option>}
        {can('payroll', 'add') && <option value={STAFF_ADVANCE}>Salary Advance (pay an employee)</option>}
      </select>
    </div>
  );

  // Supplier payment in cash: supplier, bill and amount — saved on the bill (Supplier Ledger) and shown here as cash out.
  if (toSupplier)
    return (
      <div className="space-y-4 p-6">
        {categoryField}
        {can('purchases', 'edit') ? (
          <SupplierPaymentEntryForm
            ledger="cash"
            defaultDate={date}
            onCancel={onClose}
            onDone={() => {
              onAdded(false);
              onClose();
            }}
          />
        ) : (
          <p className="text-sm text-slate-600">Paying a supplier needs the Purchases Edit privilege — ask an Admin, or pay it from Purchases.</p>
        )}
      </div>
    );

  // Salary advance paid in cash: employee, date and amount — saved as an advance on their payroll.
  if (toAdvance)
    return (
      <div className="space-y-4 p-6">
        {categoryField}
        <SalaryAdvancePaymentForm
          onCancel={onClose}
          onDone={() => {
            onAdded(false);
            onClose();
          }}
        />
      </div>
    );

  // Its own form (employee, allowance type, Cash or Bank), saved as a payment linked to the payroll record.
  if (toAllowance)
    return (
      <div className="space-y-4 p-6">
        {categoryField}
        <AllowancePaymentForm
          onCancel={onClose}
          onDone={() => {
            onAdded(false);
            onClose();
          }}
        />
      </div>
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            toBank
              ? addBankEntry({ bankId, date, type: 'Cash Deposit', amount, note: description })
              : addExpense({
                  date,
                  category,
                  subcategory,
                  description,
                  amount,
                  payType: isDue ? 'Due' : 'Cash',
                  dueDate: isDue ? dueDate : undefined,
                }),
          () => {
            onAdded(isDue);
            onClose();
          },
        );
      }}
      className="space-y-4 p-6"
    >
      {categoryField}

      {toBank && (
        <div>
          <label className={labelCls}>Bank *</label>
          {banks.length ? (
            <select required value={bankId} onChange={(e) => setBankId(Number(e.target.value))} className={inputCls}>
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.accountNo ? ` (${b.accountNo})` : ''} — {formatLKR(b.balance)}
                </option>
              ))}
            </select>
          ) : (
            <p className="text-xs text-slate-500">
              No banks yet —{' '}
              <a href="/bank-ledger" className="text-blue-600 hover:underline">
                add one in the Bank Ledger
              </a>
              .
            </p>
          )}
        </div>
      )}

      {!toBank && cat.subcategories.length > 0 && (
        <div>
          <label className={labelCls}>Sub Category</label>
          <select value={subcategory} onChange={(e) => setSubcategory(e.target.value)} className={inputCls}>
            <option value="">— None —</option>
            {cat.subcategories.map((s) => (
              <option key={s.id} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {canBeDue && (
        <div className="grid grid-cols-2 gap-2">
          {(['Cash', 'Due'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setPayType(t)}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                payType === t
                  ? t === 'Cash'
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-rose-600 bg-rose-600 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {t === 'Cash' ? 'Paid now (cash)' : 'Due Payment (pay later)'}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Date *</label>
          <input type="date" required max={isoDate()} value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Amount (LKR) *</label>
          <input
            type="number"
            required
            min={0.01}
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            className={inputCls}
          />
        </div>
      </div>
      <div>
        <label className={labelCls}>
          Description <span className="font-normal text-slate-400">(optional)</span>
        </label>
        {/* Optional: left empty, the entry is saved with its sub category or category name. */}
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={200}
          placeholder={
            category === 'Bank Deposit' || toBank
              ? 'e.g. Deposit to BOC current account'
              : category === 'Cash In / Top-up'
                ? 'e.g. Cash from owner for the cash ledger'
                : 'e.g. Electricity bill, Tea & lunch — optional'
          }
          className={inputCls}
        />
      </div>
      {isDue && (
        <div>
          <label className={labelCls}>Pay By (due date)</label>
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputCls} />
        </div>
      )}
      <ModalFooter
        onCancel={onClose}
        submitLabel={toBank ? 'Deposit to Bank' : isDue ? 'Save Due Payment' : `Save ${category === 'Cash In / Top-up' ? 'Cash In' : category}`}
        pending={pending}
        disabled={!amount || (toBank && !bankId)}
      />
    </form>
  );
}
