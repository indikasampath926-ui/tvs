'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDownCircle, Clock, Landmark, Plus, Receipt, Trash2, Truck } from 'lucide-react';
import { addExpense, deleteExpense, setExpenseStatus } from '@/actions/expenses';
import { setPurchaseStatus } from '@/actions/purchases';
import { PayStatusSelect } from '@/components/PayStatusSelect';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { formatLKR, isoDate, monthLabel } from '@/lib/format';
import { findCashCategory, type CashCategory, type Expense, type PurchaseInvoice } from '@/lib/types';

type Tab = 'cash' | 'due' | 'supplier';

const CATEGORY_CLS: Record<string, string> = {
  Expense: 'border-rose-200 bg-rose-50 text-rose-700',
  'Bank Deposit': 'border-blue-200 bg-blue-50 text-blue-700',
  'Supplier Payment': 'border-amber-200 bg-amber-50 text-amber-800',
  'Cash In / Top-up': 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Other: 'border-slate-200 bg-slate-50 text-slate-600',
};

/** One cash movement in the month (Cash In / Out tab). */
type Entry = { key: string; date: string; description: string; category: string; cashIn: number; cashOut: number; expenseId?: number };

export function CashBookView({
  month,
  expenses,
  purchases,
  categories,
}: {
  month: string;
  expenses: Expense[];
  purchases: PurchaseInvoice[];
  /** Settings → Cash Categories. */
  categories: CashCategory[];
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
  const { pending, run } = useAction();
  const today = isoDate();
  const inMonth = (d: string | null) => !!d && d.startsWith(month);

  // Every petty cash movement in the month, by the date the cash actually moved.
  const entries = useMemo<Entry[]>(() => {
    const list: Entry[] = [];
    for (const e of expenses) {
      const cat = cashCategory(e.category);
      const inOut = (amount: number) => (cat.flow === 'in' ? { cashIn: amount, cashOut: 0 } : { cashIn: 0, cashOut: amount });
      if (e.payType === 'Cash' && inMonth(e.date))
        list.push({ key: `e${e.id}`, date: e.date, description: e.description, category: cat.name, ...inOut(e.amount), expenseId: e.id });
      if (e.payType === 'Due' && e.status === 'Done' && inMonth(e.paidDate))
        list.push({ key: `d${e.id}`, date: e.paidDate!, description: `${e.description} (due payment settled)`, category: cat.name, ...inOut(e.amount) });
    }
    for (const p of purchases) {
      const label = `${p.supplierName}${p.billNo ? ` — invoice #${p.billNo}` : ''}`;
      if (p.paymentType === 'Cash' && inMonth(p.billDate)) list.push({ key: `p${p.id}`, date: p.billDate, description: label, category: 'Supplier Payment', cashIn: 0, cashOut: p.total });
      if (p.paymentType !== 'Cash' && p.status === 'Done' && inMonth(p.paidDate))
        list.push({ key: `s${p.id}`, date: p.paidDate!, description: `${label} (${p.paymentType.toLowerCase()} settled)`, category: 'Supplier Payment', cashIn: 0, cashOut: p.total });
    }
    return list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenses, purchases, month, categories]);

  const due = expenses.filter((e) => e.payType === 'Due');
  const supplierBills = purchases.filter((p) => p.paymentType !== 'Cash');
  const sum = (list: Entry[], k: 'cashIn' | 'cashOut') => list.reduce((s, e) => s + e[k], 0);

  const totals = {
    outToday: sum(entries.filter((e) => e.date === today), 'cashOut'),
    cashIn: sum(entries, 'cashIn'),
    cashOut: sum(entries, 'cashOut'),
    expenses: sum(entries.filter((e) => cashCategory(e.category).isExpense), 'cashOut'),
    deposits: sum(entries.filter((e) => e.category === 'Bank Deposit'), 'cashOut'),
    dueOpen: due.filter((e) => e.status !== 'Done').reduce((s, e) => s + e.amount, 0),
    dueOpenCount: due.filter((e) => e.status !== 'Done').length,
    supplierOpen: supplierBills.filter((p) => p.status !== 'Done').reduce((s, p) => s + p.total, 0),
    supplierOpenCount: supplierBills.filter((p) => p.status !== 'Done').length,
  };

  const card = (label: string, value: string, sub: string, Icon: typeof Receipt, tone: string, onClick?: () => void) => (
    <button type="button" onClick={onClick} className={`${cardCls} p-4 text-left transition-colors hover:border-slate-300`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${tone}`}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <p className="mt-2 truncate text-xl font-bold text-slate-900 sm:text-2xl">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{sub}</p>
    </button>
  );

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'cash', label: 'Cash In / Out', count: entries.length },
    { key: 'due', label: 'Due Payments', count: totals.dueOpenCount },
    { key: 'supplier', label: 'Supplier Bills (Credit / Cheque)', count: totals.supplierOpenCount },
  ];

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {card('Cash Out Today', formatLKR(totals.outToday), 'Taken out of petty cash today', ArrowDownCircle, 'bg-slate-100 text-slate-600', () => setTab('cash'))}
        {card(`Expenses — ${monthLabel(month)}`, formatLKR(totals.expenses), 'Business expenses only', Receipt, 'bg-rose-50 text-rose-600', () => setTab('cash'))}
        {card(`Bank Deposits — ${monthLabel(month)}`, formatLKR(totals.deposits), 'Cash taken to the bank', Landmark, 'bg-blue-50 text-blue-600', () => setTab('cash'))}
        {card('Due Payments', formatLKR(totals.dueOpen), `${totals.dueOpenCount} not done yet`, Clock, 'bg-amber-50 text-amber-600', () => setTab('due'))}
        {card('Supplier Bills to Pay', formatLKR(totals.supplierOpen), `${totals.supplierOpenCount} credit / cheque bills`, Truck, 'bg-orange-50 text-orange-600', () => setTab('supplier'))}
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
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && router.push(`/cash-book?month=${e.target.value}`)}
            className={`${inputCls} w-auto py-1.5 text-xs`}
          />
        </div>
        <button onClick={() => setAddOpen(true)} className={`${btn('primary')} self-start lg:self-auto`}>
          <Plus className="h-4 w-4" /> Add Entry
        </button>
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
                {entries.length === 0 && <EmptyRow colSpan={6}>No petty cash entries in {monthLabel(month)}.</EmptyRow>}
                {entries.map((o) => (
                  <tr key={o.key} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 text-xs whitespace-nowrap text-slate-600">{o.date}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{o.description}</td>
                    <td className="px-4 py-2.5">
                      <Badge cls={categoryCls(o.category)}>{o.category}</Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap text-emerald-700">{o.cashIn ? formatLKR(o.cashIn) : ''}</td>
                    <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap text-slate-900">{o.cashOut ? formatLKR(o.cashOut) : ''}</td>
                    <td className="px-4 py-2.5 text-right">
                      {o.expenseId && (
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
              {entries.length > 0 && (
                <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
                  <tr>
                    <td colSpan={3} className="px-4 py-2.5 text-right font-semibold text-slate-600">
                      Totals for {monthLabel(month)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold text-emerald-700">{formatLKR(totals.cashIn)}</td>
                    <td className="px-4 py-2.5 text-right font-bold text-slate-900">{formatLKR(totals.cashOut)}</td>
                    <td />
                  </tr>
                  <tr>
                    <td colSpan={3} className="px-4 pb-2.5 text-right text-xs text-slate-500">
                      of which expenses {formatLKR(totals.expenses)} • bank deposits {formatLKR(totals.deposits)}
                    </td>
                    <td colSpan={2} className="px-4 pb-2.5 text-right text-xs font-semibold text-slate-700">
                      Net: {formatLKR(totals.cashIn - totals.cashOut)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              )}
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
                {due.length === 0 && <EmptyRow colSpan={7}>No due payments. Use “Add Entry” → Due Payment.</EmptyRow>}
                {due.map((e) => {
                  const overdue = e.status !== 'Done' && e.dueDate && e.dueDate < today;
                  return (
                    <tr key={e.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap text-slate-600">{e.date}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{e.description}</td>
                      <td className="px-4 py-2.5">
                        <Badge cls={categoryCls(e.category)}>{e.category}</Badge>
                      </td>
                      <td className={`px-4 py-2.5 text-xs whitespace-nowrap ${overdue ? 'font-semibold text-rose-600' : 'text-slate-600'}`}>
                        {e.dueDate ?? '—'}
                        {overdue && ' (overdue)'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap text-slate-900">{formatLKR(e.amount)}</td>
                      <td className="px-4 py-2.5">
                        <PayStatusSelect value={e.status} disabled={pending} onChange={(s) => run(() => setExpenseStatus(e.id, s))} />
                        {e.paidDate && <div className="mt-1 text-[11px] text-slate-400">Paid {e.paidDate}</div>}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          title="Delete"
                          disabled={pending}
                          onClick={() => confirm(`Delete "${e.description}" (${formatLKR(e.amount)})?`) && run(() => deleteExpense(e.id))}
                          className="text-rose-400 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {tab === 'supplier' && (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className={theadRowCls}>
                  <th className="px-4 py-3">Bill Date</th>
                  <th className="px-4 py-3">Supplier / Invoice</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {supplierBills.length === 0 && <EmptyRow colSpan={5}>No credit or cheque supplier bills. Add them under Spare Parts → Supplier Invoices.</EmptyRow>}
                {supplierBills.map((p) => {
                  const overdue = p.status !== 'Done' && p.dueDate && p.dueDate < today;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap text-slate-600">{p.billDate}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900">{p.supplierName}</div>
                        {p.billNo && <div className="text-xs text-slate-500">Invoice #{p.billNo}</div>}
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        <Badge cls={p.paymentType === 'Cheque' ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-amber-200 bg-amber-50 text-amber-800'}>{p.paymentType}</Badge>
                        <div className={`mt-1 ${overdue ? 'font-semibold text-rose-600' : 'text-slate-500'}`}>
                          {p.paymentType === 'Cheque' ? `#${p.chequeNo}${p.chequeBank ? ` • ${p.chequeBank}` : ''} • dated ${p.dueDate}` : p.dueDate ? `Due ${p.dueDate}` : 'No due date'}
                          {overdue && ' (overdue)'}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap text-slate-900">{formatLKR(p.total)}</td>
                      <td className="px-4 py-2.5">
                        <PayStatusSelect value={p.status} disabled={pending} onChange={(s) => run(() => setPurchaseStatus(p.id, s))} />
                        {p.paidDate && <div className="mt-1 text-[11px] text-slate-400">Paid {p.paidDate}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Petty Cash Entry" size="max-w-md">
        {addOpen && <EntryForm categories={categories} onClose={() => setAddOpen(false)} onAdded={(isDue) => setTab(isDue ? 'due' : 'cash')} />}
      </Modal>
    </>
  );
}

function EntryForm({ categories, onClose, onAdded }: { categories: CashCategory[]; onClose: () => void; onAdded: (isDue: boolean) => void }) {
  const [category, setCategory] = useState<string>(() => (categories.some((c) => c.name === 'Expense') ? 'Expense' : (categories[0]?.name ?? '')));
  const [payType, setPayType] = useState<'Cash' | 'Due'>('Cash');
  const [date, setDate] = useState(isoDate());
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const { pending, run } = useAction();

  const cat = findCashCategory(categories, category);
  // Only categories set as "can be due" (Settings → Cash Categories) offer Pay later.
  const canBeDue = cat.flow === 'out' && cat.canBeDue;
  const isDue = canBeDue && payType === 'Due';

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => addExpense({ date, category, description, amount, payType: isDue ? 'Due' : 'Cash', dueDate: isDue ? dueDate : undefined }),
          () => {
            onAdded(isDue);
            onClose();
          },
        );
      }}
      className="space-y-4 p-6"
    >
      <div>
        <label className={labelCls}>Category *</label>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
          {categories.map((c) => (
            <option key={c.id} value={c.name}>
              {c.name} {c.flow === 'in' ? '(cash in)' : ''}
            </option>
          ))}
        </select>
        <p className="mt-1 text-[11px] text-slate-500">
          {cat.flow === 'in' ? 'Cash coming into the petty cash' : cat.isExpense ? 'Cash out — counted as an expense' : 'Cash out — not an expense'}
          {' · '}
          <a href="/settings/cash-categories" className="text-blue-600 hover:underline">
            Manage categories
          </a>
        </p>
      </div>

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
          <input type="number" required min={0.01} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={inputCls} />
        </div>
      </div>
      <div>
        <label className={labelCls}>Description *</label>
        <input
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={200}
          placeholder={category === 'Bank Deposit' ? 'e.g. Deposit to BOC current account' : category === 'Cash In / Top-up' ? 'e.g. Cash from owner for petty cash' : 'e.g. Electricity bill, Tea & lunch'}
          className={inputCls}
        />
      </div>
      {isDue && (
        <div>
          <label className={labelCls}>Pay By (due date)</label>
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputCls} />
        </div>
      )}
      <ModalFooter onCancel={onClose} submitLabel={isDue ? 'Save Due Payment' : `Save ${category === 'Cash In / Top-up' ? 'Cash In' : category}`} pending={pending} disabled={!description.trim() || !amount} />
    </form>
  );
}
