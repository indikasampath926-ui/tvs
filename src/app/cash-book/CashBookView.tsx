'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Banknote, CalendarClock, Clock, Plus, Trash2, Truck } from 'lucide-react';
import { addExpense, deleteExpense, setExpenseStatus } from '@/actions/expenses';
import { setPurchaseStatus } from '@/actions/purchases';
import { PayStatusSelect } from '@/components/PayStatusSelect';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { formatLKR, isoDate, monthLabel } from '@/lib/format';
import type { Expense, PurchaseInvoice } from '@/lib/types';

type Tab = 'cash' | 'due' | 'supplier';

/** One line of money paid out (for the Cash Payments tab). */
type Outflow = { key: string; date: string; description: string; source: string; amount: number; expenseId?: number };

export function CashBookView({ month, expenses, purchases }: { month: string; expenses: Expense[]; purchases: PurchaseInvoice[] }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('cash');
  const [addOpen, setAddOpen] = useState(false);
  const { pending, run } = useAction();
  const today = isoDate();
  const inMonth = (d: string | null) => !!d && d.startsWith(month);

  // Cash Payments = everything actually paid out in the month, by the date it was paid.
  const outflows = useMemo<Outflow[]>(() => {
    const list: Outflow[] = [];
    for (const e of expenses) {
      if (e.payType === 'Cash' && inMonth(e.date)) list.push({ key: `e${e.id}`, date: e.date, description: e.description, source: 'Cash expense', amount: e.amount, expenseId: e.id });
      if (e.payType === 'Due' && e.status === 'Done' && inMonth(e.paidDate))
        list.push({ key: `d${e.id}`, date: e.paidDate!, description: e.description, source: 'Due payment settled', amount: e.amount });
    }
    for (const p of purchases) {
      const label = `${p.supplierName}${p.billNo ? ` — bill #${p.billNo}` : ''}`;
      if (p.paymentType === 'Cash' && inMonth(p.billDate)) list.push({ key: `p${p.id}`, date: p.billDate, description: label, source: 'Supplier (cash)', amount: p.total });
      if (p.paymentType !== 'Cash' && p.status === 'Done' && inMonth(p.paidDate))
        list.push({ key: `s${p.id}`, date: p.paidDate!, description: label, source: `Supplier ${p.paymentType.toLowerCase()} settled`, amount: p.total });
    }
    return list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenses, purchases, month]);

  const due = expenses.filter((e) => e.payType === 'Due');
  const supplierBills = purchases.filter((p) => p.paymentType !== 'Cash');

  const totals = {
    today: outflows.filter((o) => o.date === today).reduce((s, o) => s + o.amount, 0),
    month: outflows.reduce((s, o) => s + o.amount, 0),
    dueOpen: due.filter((e) => e.status !== 'Done').reduce((s, e) => s + e.amount, 0),
    dueOpenCount: due.filter((e) => e.status !== 'Done').length,
    supplierOpen: supplierBills.filter((p) => p.status !== 'Done').reduce((s, p) => s + p.total, 0),
    supplierOpenCount: supplierBills.filter((p) => p.status !== 'Done').length,
  };

  const card = (label: string, value: string, sub: string, Icon: typeof Banknote, tone: string, onClick?: () => void) => (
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
    { key: 'cash', label: 'Cash Payments', count: outflows.length },
    { key: 'due', label: 'Due Payments', count: totals.dueOpenCount },
    { key: 'supplier', label: 'Supplier Bills (Credit / Cheque)', count: totals.supplierOpenCount },
  ];

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {card('Paid Today', formatLKR(totals.today), 'Cash out today', Banknote, 'bg-emerald-50 text-emerald-600', () => setTab('cash'))}
        {card(`Paid in ${monthLabel(month)}`, formatLKR(totals.month), `${outflows.length} payments`, CalendarClock, 'bg-blue-50 text-blue-600', () => setTab('cash'))}
        {card('Due Payments', formatLKR(totals.dueOpen), `${totals.dueOpenCount} not done yet`, Clock, 'bg-rose-50 text-rose-600', () => setTab('due'))}
        {card('Supplier Bills to Pay', formatLKR(totals.supplierOpen), `${totals.supplierOpenCount} credit / cheque bills`, Truck, 'bg-amber-50 text-amber-600', () => setTab('supplier'))}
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
          <Plus className="h-4 w-4" /> Add Expense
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
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="w-10 px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {outflows.length === 0 && <EmptyRow colSpan={5}>No payments in {monthLabel(month)}.</EmptyRow>}
                {outflows.map((o) => (
                  <tr key={o.key} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 text-xs whitespace-nowrap text-slate-600">{o.date}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{o.description}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">{o.source}</td>
                    <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap text-slate-900">{formatLKR(o.amount)}</td>
                    <td className="px-4 py-2.5 text-right">
                      {o.expenseId && (
                        <button
                          title="Delete"
                          disabled={pending}
                          onClick={() => confirm(`Delete "${o.description}" (${formatLKR(o.amount)})?`) && run(() => deleteExpense(o.expenseId!))}
                          className="text-rose-400 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              {outflows.length > 0 && (
                <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
                  <tr>
                    <td colSpan={3} className="px-4 py-2.5 text-right font-semibold text-slate-600">
                      Total paid in {monthLabel(month)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold text-slate-900">{formatLKR(totals.month)}</td>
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
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="w-10 px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {due.length === 0 && <EmptyRow colSpan={6}>No due payments. Use “Add Expense” → Due Payment.</EmptyRow>}
                {due.map((e) => {
                  const overdue = e.status !== 'Done' && e.dueDate && e.dueDate < today;
                  return (
                    <tr key={e.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap text-slate-600">{e.date}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{e.description}</td>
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
                  <th className="px-4 py-3">Supplier / Bill</th>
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
                        {p.billNo && <div className="text-xs text-slate-500">Bill #{p.billNo}</div>}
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

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Expense" size="max-w-md">
        {addOpen && <ExpenseForm onClose={() => setAddOpen(false)} onAdded={(t) => setTab(t === 'Due' ? 'due' : 'cash')} />}
      </Modal>
    </>
  );
}

function ExpenseForm({ onClose, onAdded }: { onClose: () => void; onAdded: (type: 'Cash' | 'Due') => void }) {
  const [payType, setPayType] = useState<'Cash' | 'Due'>('Cash');
  const [date, setDate] = useState(isoDate());
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const { pending, run } = useAction();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => addExpense({ date, description, amount, payType, dueDate: payType === 'Due' ? dueDate : undefined }),
          () => {
            onAdded(payType);
            onClose();
          },
        );
      }}
      className="space-y-4 p-6"
    >
      <div className="grid grid-cols-2 gap-2">
        {(['Cash', 'Due'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setPayType(t)}
            className={`rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${
              payType === t
                ? t === 'Cash'
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-rose-600 bg-rose-600 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t === 'Cash' ? 'Cash Payment (paid now)' : 'Due Payment (pay later)'}
          </button>
        ))}
      </div>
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
        <input required value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="e.g. Electricity bill, Tea & lunch, Shop rent" className={inputCls} />
      </div>
      {payType === 'Due' && (
        <div>
          <label className={labelCls}>Pay By (due date)</label>
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputCls} />
        </div>
      )}
      <ModalFooter onCancel={onClose} submitLabel={payType === 'Cash' ? 'Save Cash Payment' : 'Save Due Payment'} pending={pending} disabled={!description.trim() || !amount} />
    </form>
  );
}
