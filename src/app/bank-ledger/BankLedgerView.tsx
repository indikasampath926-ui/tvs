'use client';

import { useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  HandCoins,
  Landmark,
  Pencil,
  Plus,
  Printer,
  Trash2,
  Wallet,
} from 'lucide-react';
import { addBank, addBankEntry, deleteBank, deleteBankTransaction, updateBank } from '@/actions/bank';
import { useCan } from '@/components/Permissions';
import { InfoTip } from '@/components/InfoTip';
import { AllowancePaymentForm } from '@/components/AllowancePaymentForm';
import { SalaryAdvancePaymentForm } from '@/components/SalaryAdvancePaymentForm';
import { SupplierPaymentEntryForm } from '@/components/SupplierPaymentEntryForm';
import { SupplierBreakdownModal, SupplierChip, SupplierSubLedgerModal } from '@/components/SupplierSubLedger';
import { SUPPLIER_PAYMENT_CATEGORY, groupBySupplier } from '@/lib/supplier-accounts';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, formToObject, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { downloadCsv } from '@/lib/csv';
import { formatLKR, isoDate } from '@/lib/format';
import { downloadTablePdf } from '@/lib/tablePdf';
import { ALLOWANCES_CATEGORY, BANK_CATEGORY_KIND_LABELS, SALARY_ADVANCE_CATEGORY, bankProfit, kindFitsType, type Bank, type BankCategoryKind, type BankTransaction, type BankTxnType } from '@/lib/types';

type Category = { name: string; kind: BankCategoryKind };

const TYPE_CLS: Record<BankTxnType, string> = {
  'Cash Deposit': 'border-blue-200 bg-blue-50 text-blue-700',
  Deposit: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Withdrawal: 'border-rose-200 bg-rose-50 text-rose-700',
};
const TYPES: BankTxnType[] = ['Cash Deposit', 'Deposit', 'Withdrawal'];
// Cash deposits are made from the Cash Ledger (Bank Ledger category), so the entry form offers only these.
const ENTRY_TYPES = ['Deposit', 'Withdrawal'] as const;
type EntryType = (typeof ENTRY_TYPES)[number];
const filterSelCls = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none sm:w-48';
const exportBtnCls =
  'inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50';
const dateCls = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none';

const isIn = (t: BankTransaction) => t.type !== 'Withdrawal';
const addDays = (d: string, days: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + days);
  return x.toISOString().slice(0, 10);
};
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const bankLabel = (b: Bank) => (b.accountNo ? `${b.name} (${b.accountNo})` : b.name);

/** Bank Ledger — laid out like the Cash Ledger: bank boxes and figures on top, entry form on the left, filters and the ledger on the right. */
export function BankLedgerView({
  banks,
  txns,
  categories,
}: {
  banks: Bank[];
  txns: BankTransaction[];
  /** Settings → Bank Categories: income (deposits), expense / owner drawings (withdrawals). */
  categories: Category[];
}) {
  const can = useCan();
  const { pending, run } = useAction();
  const today = isoDate();
  const [bankF, setBankF] = useState(0); // 0 = all banks
  const [typeF, setTypeF] = useState(''); // '' | a type | 'cat:<category>'
  // Opens on today, so the opening balance is the balance at the start of today; picking a range moves it to the start date.
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [bankForm, setBankForm] = useState<Bank | 'new' | null>(null);
  const [entryKey, setEntryKey] = useState(0);
  // Supplier breakdown (payments in the period, per supplier) and one supplier's sub-ledger.
  const [byOpen, setByOpen] = useState(false);
  const [subSupplier, setSubSupplier] = useState<number | null>(null);

  // Entries made elsewhere need that module's Edit privilege to reverse.
  const lockedReason = (t: BankTransaction) =>
    t.invoiceNumber && !can('billing', 'edit')
      ? `Payment on ${t.invoiceNumber} — reversing it needs the Invoices Edit privilege`
      : t.payrollRecordId && !can('payroll', 'edit')
        ? 'Salary payment — reversing it needs the Payroll Edit privilege'
        : t.allowancePaymentId && !can('payroll', 'delete')
          ? 'Allowance payment — deleting it needs the Payroll Delete privilege'
          : t.purchasePaymentId && !can('purchases', 'edit')
            ? 'Supplier payment — deleting it needs the Purchases Edit privilege'
            : t.salaryAdvanceId && !can('payroll', 'delete')
              ? 'Salary advance — deleting it needs the Payroll Delete privilege'
              : null;
  const bankById = useMemo(() => new Map(banks.map((b) => [b.id, b])), [banks]);
  const ofBank = (t: BankTransaction) => !bankF || t.bankId === bankF;
  const shownBanks = bankF ? banks.filter((b) => b.id === bankF) : banks;

  // Opening = the balance at the start of `from`: opening balances + everything dated before it (for the bank(s) shown).
  const opening = useMemo(
    () =>
      shownBanks.reduce((s, b) => s + b.openingBalance, 0) +
      txns.filter((t) => ofBank(t) && t.date < from).reduce((s, t) => s + (isIn(t) ? t.amount : -t.amount), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [banks, txns, bankF, from],
  );
  const inRange = txns.filter((t) => ofBank(t) && t.date >= from && t.date <= to);
  const shown = inRange.filter((t) => !typeF || (typeF.startsWith('cat:') ? t.category === typeF.slice(4) : t.type === typeF));
  const credit = inRange.filter(isIn).reduce((s, t) => s + t.amount, 0);
  const debit = inRange.filter((t) => !isIn(t)).reduce((s, t) => s + t.amount, 0);
  const closing = opening + credit - debit;
  // Profit for the period: income less expenses; owner drawings and cash deposits are left out.
  const profit = bankProfit(inRange);
  const totalBalance = banks.reduce((s, b) => s + b.balance, 0);
  const single = from === to;
  const period = single ? (to === today ? 'today' : to) : `${from} to ${to}`;
  const span = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
  const goRange = (f: string, t: string) => {
    if (f > t) [f, t] = [t, f];
    setFrom(f);
    setTo(t > today ? today : t);
  };
  const quick = (key: string) => {
    if (key === 'today') goRange(today, today);
    if (key === 'yesterday') goRange(addDays(today, -1), addDays(today, -1));
    if (key === 'week') goRange(addDays(today, -6), today);
    if (key === 'month') goRange(monthStart(today), today);
    if (key === 'lastmonth') goRange(monthStart(addDays(monthStart(today), -1)), addDays(monthStart(today), -1));
  };

  const exportData = () => {
    const bankName = bankF ? bankLabel(bankById.get(bankF)!) : 'All banks';
    const columns = [
      { label: 'Date', w: 12 },
      { label: 'Bank', w: 22 },
      { label: 'Description', w: 30 },
      { label: 'Type', w: 14 },
      { label: 'Category', w: 16 },
      { label: 'Credit', w: 12, right: true },
      { label: 'Debit', w: 12, right: true },
    ];
    const rows = shown.map((t) => [
      t.date,
      bankById.get(t.bankId)?.name ?? '',
      t.description,
      t.type,
      t.category ?? '',
      isIn(t) ? t.amount.toFixed(2) : '',
      isIn(t) ? '' : t.amount.toFixed(2),
    ]);
    const summary: [string, string][] = [
      [`Opening balance (start of ${from})`, formatLKR(opening)],
      ['Total credit', formatLKR(credit)],
      ['Total debit', formatLKR(debit)],
      ['Income', formatLKR(profit.income)],
      ['Expenses', formatLKR(profit.expenses)],
      ['Owner drawings (not in profit)', formatLKR(profit.drawings)],
      ['Net profit (income - expenses)', formatLKR(profit.netProfit)],
      ['Closing balance', formatLKR(closing)],
    ];
    return {
      name: `bank-ledger_${from}_${to}`,
      title: 'Bank Ledger',
      subtitle: [
        `Period: ${single ? to : `${from} to ${to}`}`,
        bankName,
        typeF ? (typeF.startsWith('cat:') ? `Category: ${typeF.slice(4)}` : `Type: ${typeF}`) : '',
      ]
        .filter(Boolean)
        .join('   |   '),
      columns,
      rows,
      summary,
    };
  };
  const exportCsv = () => {
    const d = exportData();
    downloadCsv(`${d.name}.csv`, [[d.title], [d.subtitle], [], d.columns.map((c) => c.label), ...d.rows, [], ...d.summary]);
  };
  const exportPdf = (print = false) => {
    const d = exportData();
    void downloadTablePdf({ ...d, filename: `${d.name}.pdf`, print });
  };

  const chip = (label: string, value: string, Icon: typeof Wallet, tone: string) => (
    <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-500 shadow-xs">
      <Icon className={`h-4 w-4 ${tone}`} /> {label} <b className="text-base text-slate-900">{value}</b>
    </div>
  );

  return (
    <>
      {/* Bank boxes: click one to see only that bank (click again for all). */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => setBankF(0)}
          className={`rounded-xl border p-4 text-left shadow-xs transition-colors ${!bankF ? 'border-blue-400 bg-blue-50 ring-2 ring-blue-500/20' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase">
            <Landmark className="h-4 w-4 text-blue-600" /> All banks
          </div>
          <p className="mt-2 text-xl font-bold text-slate-900">{formatLKR(totalBalance)}</p>
          <p className="text-xs text-slate-500">
            {banks.length} account{banks.length === 1 ? '' : 's'}
          </p>
        </button>
        {banks.map((b) => (
          <div
            key={b.id}
            role="button"
            tabIndex={0}
            onClick={() => setBankF(bankF === b.id ? 0 : b.id)}
            onKeyDown={(e) => e.key === 'Enter' && setBankF(bankF === b.id ? 0 : b.id)}
            className={`group cursor-pointer rounded-xl border p-4 shadow-xs transition-colors ${bankF === b.id ? 'border-blue-400 bg-blue-50 ring-2 ring-blue-500/20' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold text-slate-900">{b.name}</p>
                <p className="truncate text-xs text-slate-500">
                  {b.accountNo ? `A/C ${b.accountNo}` : 'No account no.'}
                  {b.branch ? ` • ${b.branch}` : ''}
                </p>
              </div>
              <span className="flex shrink-0 gap-1 opacity-60 group-hover:opacity-100">
                {can('bank', 'edit') && (
                  <button
                    type="button"
                    title="Edit bank"
                    onClick={(e) => {
                      e.stopPropagation();
                      setBankForm(b);
                    }}
                    className="rounded p-1 text-slate-500 hover:bg-white hover:text-blue-600"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
                {can('bank', 'delete') && (
                  <button
                    type="button"
                    title={b.txnCount ? 'Has transactions — cannot be removed' : 'Remove bank'}
                    disabled={pending || b.txnCount > 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm(`Remove ${bankLabel(b)}?`)) run(() => deleteBank(b.id));
                    }}
                    className="rounded p-1 text-rose-400 hover:bg-white hover:text-rose-700 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </span>
            </div>
            <p className={`mt-2 text-xl font-bold ${b.balance < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{formatLKR(b.balance)}</p>
            <p className="text-xs text-slate-500">
              {b.txnCount} entr{b.txnCount === 1 ? 'y' : 'ies'}
            </p>
            {b.postDated > 0 && (
              <p className="text-[11px] text-blue-700" title="Post-dated cheques — withdrawn on their dates, not yet taken off the balance">
                {formatLKR(b.postDated)} post-dated cheques
              </p>
            )}
          </div>
        ))}
        {can('bank', 'add') && (
          <button
            type="button"
            onClick={() => setBankForm('new')}
            className="flex min-h-28 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-300 bg-white/60 text-sm font-medium text-slate-500 transition-colors hover:border-blue-400 hover:text-blue-600"
          >
            <Plus className="h-5 w-5" /> Add Bank
          </button>
        )}
      </div>

      {/* Figures for the period and bank(s) shown — like the Cash Ledger. */}
      <div className="flex flex-wrap gap-2">
        {chip(`Opening Balance (${from === today ? 'today' : from})`, formatLKR(opening), Wallet, 'text-slate-600')}
        {chip('Credit', formatLKR(credit), ArrowUpCircle, 'text-emerald-600')}
        {chip('Debit', formatLKR(debit), ArrowDownCircle, 'text-rose-600')}
        {chip('Closing Balance', formatLKR(closing), Wallet, closing < 0 ? 'text-rose-600' : 'text-blue-600')}
        {chip('Owner Drawings (not in profit)', formatLKR(profit.drawings), HandCoins, 'text-amber-600')}
      </div>

      <div className={can('bank', 'add') ? 'grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]' : ''}>
        {can('bank', 'add') && (
          <div className={`${cardCls} overflow-hidden lg:sticky lg:top-4`}>
            <div className="border-b border-slate-200 px-5 py-3">
              <h3 className="text-base font-semibold text-slate-900">Add Bank Ledger Entry</h3>
            </div>
            <EntryForm key={entryKey} banks={banks} categories={categories} defaultBank={bankF} onDone={() => setEntryKey((k) => k + 1)} />
          </div>
        )}

        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bankF}
              onChange={(e) => setBankF(Number(e.target.value))}
              title="Bank"
              className={`${filterSelCls} ${bankF ? 'border-blue-400 text-blue-700' : ''}`}
            >
              <option value={0}>All banks</option>
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {bankLabel(b)}
                </option>
              ))}
            </select>
            <select
              value={typeF}
              onChange={(e) => setTypeF(e.target.value)}
              title="Type"
              className={`${filterSelCls} ${typeF ? 'border-blue-400 text-blue-700' : ''}`}
            >
              <option value="">All types</option>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
              {(['income', 'expense', 'drawings'] as const).map((k) => {
                const list = categories.filter((c) => c.kind === k);
                return (
                  list.length > 0 && (
                    <optgroup key={k} label={BANK_CATEGORY_KIND_LABELS[k]}>
                      {list.map((c) => (
                        <option key={c.name} value={`cat:${c.name}`}>
                          {c.name}
                        </option>
                      ))}
                    </optgroup>
                  )
                );
              })}
            </select>
            {/* Date range: From – To. Arrows move the whole range. */}
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                title={single ? 'Previous day' : `Previous ${span} days`}
                onClick={() => goRange(addDays(from, -span), addDays(to, -span))}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input type="date" value={from} max={to} title="From" onChange={(e) => e.target.value && goRange(e.target.value, to)} className={dateCls} />
              <span className="px-0.5 text-xs text-slate-400">to</span>
              <input
                type="date"
                value={to}
                min={from}
                max={today}
                title="To"
                onChange={(e) => e.target.value && goRange(from, e.target.value)}
                className={dateCls}
              />
              <button
                type="button"
                title={single ? 'Next day' : `Next ${span} days`}
                disabled={to >= today}
                onClick={() => {
                  const t = addDays(to, span) > today ? today : addDays(to, span);
                  goRange(addDays(t, -(span - 1)), t);
                }}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <select value="" onChange={(e) => quick(e.target.value)} title="Quick range" className={dateCls}>
                <option value="">Quick range…</option>
                <option value="today">Today</option>
                <option value="yesterday">Yesterday</option>
                <option value="week">Last 7 days</option>
                <option value="month">This month</option>
                <option value="lastmonth">Last month</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setByOpen(true)}
              title="Supplier payments in this period, per supplier — click one for their sub-ledger"
              className={exportBtnCls}
            >
              By Supplier
            </button>
            {(bankF > 0 || typeF) && (
              <button
                type="button"
                onClick={() => {
                  setBankF(0);
                  setTypeF('');
                }}
                className="text-xs font-medium text-blue-600 hover:underline"
              >
                Clear filter
              </button>
            )}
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
            {/* About 7 rows tall; the rows scroll inside while the header and the totals stay in view. */}
            <div className="max-h-[560px] overflow-auto">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_#e2e8f0]">
                  <tr className={theadRowCls}>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Bank</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3 text-right">Credit</th>
                    <th className="px-4 py-3 text-right">Debit</th>
                    <th className="w-10 px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {banks.length === 0 && <EmptyRow colSpan={7}>No banks yet — press Add Bank to add your bank accounts.</EmptyRow>}
                  {banks.length > 0 && shown.length === 0 && <EmptyRow colSpan={7}>No bank entries for {period}.</EmptyRow>}
                  {shown.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap text-slate-600">{t.date}</td>
                      <td className="px-4 py-2.5 text-slate-700">{bankById.get(t.bankId)?.name ?? '—'}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {t.description}
                        {t.supplierId && t.supplierName && (
                          <div>
                            <SupplierChip name={t.supplierName} onOpen={() => setSubSupplier(t.supplierId)} />
                            {t.billNo && <span className="ml-1.5 text-[11px] font-normal text-slate-500">invoice {t.billNo}</span>}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge cls={TYPE_CLS[t.type]}>{t.type}</Badge>
                        {t.expenseId && <div className="mt-0.5 text-[11px] text-slate-500">from Cash Ledger</div>}
                        {t.invoiceNumber && <div className="mt-0.5 text-[11px] text-slate-500">payment on {t.invoiceNumber}</div>}
                        {t.payrollRecordId && <div className="mt-0.5 text-[11px] text-slate-500">salary from Payroll</div>}
                        {t.allowancePaymentId && <div className="mt-0.5 text-[11px] text-slate-500">allowance from Payroll</div>}
                        {t.purchasePaymentId && <div className="mt-0.5 text-[11px] text-slate-500">supplier payment from Purchases</div>}
                        {t.salaryAdvanceId && <div className="mt-0.5 text-[11px] text-slate-500">salary advance from Payroll</div>}
                        {t.category && (
                          <div className="mt-0.5 text-[11px] font-medium text-slate-600">
                            {t.category}
                            {t.categoryKind && <span className="font-normal text-slate-400"> · {BANK_CATEGORY_KIND_LABELS[t.categoryKind]}</span>}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap text-emerald-700">{isIn(t) ? formatLKR(t.amount) : ''}</td>
                      <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap text-slate-900">{isIn(t) ? '' : formatLKR(t.amount)}</td>
                      <td className="px-4 py-2.5 text-right">
                        {can('bank', 'delete') && (
                          <button
                            // An invoice payment is reversed on its invoice, a salary is marked unpaid — each needs its own Edit privilege too.
                            title={lockedReason(t) ?? 'Delete'}
                            disabled={pending || !!lockedReason(t)}
                            onClick={() =>
                              confirm(
                                t.invoiceNumber
                                  ? `Reverse this payment of ${formatLKR(t.amount)} on ${t.invoiceNumber}?\n\nIt is removed from this bank and from the invoice — ${formatLKR(t.amount)} goes back on the customer's credit.`
                                  : t.payrollRecordId
                                    ? `Reverse this salary payment of ${formatLKR(t.amount)}?\n\nIt is removed from this bank and the salary is marked unpaid again in Staff & Payroll.`
                                    : t.allowancePaymentId
                                      ? `Delete this allowance payment of ${formatLKR(t.amount)}?\n\nIt is removed from this bank and from Staff & Payroll → Allowances (no longer deducted from the salary).`
                                      : t.salaryAdvanceId
                                        ? `Delete this salary advance of ${formatLKR(t.amount)}?\n\nIt is removed from this bank and from Staff & Payroll (no longer deducted from the salary).`
                                        : t.purchasePaymentId
                                        ? `Delete this supplier payment of ${formatLKR(t.amount)}?\n\nIt is removed from this bank and from the supplier invoice — ${formatLKR(t.amount)} is owed to the supplier again.`
                                        : `Delete this ${t.type} of ${formatLKR(t.amount)}?${t.expenseId ? '\n\nIts Cash Ledger line is deleted too (the cash comes back).' : ''}`,
                              ) && run(() => deleteBankTransaction(t.id))
                            }
                            className="text-rose-400 hover:text-rose-700 disabled:opacity-30"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="sticky bottom-0 z-10 bg-slate-50 text-sm shadow-[0_-1px_0_0_#e2e8f0]">
                  <tr>
                    <td colSpan={4} className="px-4 py-2 text-right text-slate-600">
                      Opening balance (start of {from === today ? 'today' : from})
                    </td>
                    <td colSpan={2} className="px-4 py-2 text-right font-semibold text-slate-900">
                      {formatLKR(opening)}
                    </td>
                    <td />
                  </tr>
                  <tr>
                    <td colSpan={4} className="px-4 py-2 text-right font-semibold text-slate-600">
                      Totals for {period}
                    </td>
                    <td className="px-4 py-2 text-right font-bold text-emerald-700">{formatLKR(credit)}</td>
                    <td className="px-4 py-2 text-right font-bold text-slate-900">{formatLKR(debit)}</td>
                    <td />
                  </tr>
                  <tr className="border-t border-slate-200">
                    <td colSpan={4} className="px-4 py-2.5 text-right font-bold text-slate-700">
                      Closing balance {bankF ? `(${bankById.get(bankF)?.name})` : '(all banks)'}
                    </td>
                    <td colSpan={2} className={`px-4 py-2.5 text-right text-base font-bold ${closing < 0 ? 'text-rose-600' : 'text-blue-700'}`}>
                      {formatLKR(closing)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={!!bankForm}
        onClose={() => setBankForm(null)}
        title={bankForm === 'new' ? 'Add Bank' : `Edit ${bankForm ? bankForm.name : ''}`}
        size="max-w-md"
      >
        {bankForm && <BankForm bank={bankForm === 'new' ? null : bankForm} onClose={() => setBankForm(null)} />}
      </Modal>
      <SupplierBreakdownModal
        open={byOpen}
        onClose={() => setByOpen(false)}
        ledger="bank"
        period={`${period}${bankF ? ` • ${bankById.get(bankF)?.name ?? ''}` : ''}`}
        groups={groupBySupplier(
          inRange.filter((t) => !isIn(t)),
          (t) => ({ supplierId: t.supplierId, supplierName: t.supplierName, amount: t.amount }),
        )}
        onPick={(id) => {
          setByOpen(false);
          setSubSupplier(id);
        }}
      />
      <SupplierSubLedgerModal supplierId={subSupplier} ledger="bank" onClose={() => setSubSupplier(null)} />
    </>
  );
}

/** Inline entry form (left), like the Cash Ledger's "Add Cash Ledger Entry". */
function EntryForm({ banks, categories, defaultBank, onDone }: { banks: Bank[]; categories: Category[]; defaultBank: number; onDone: () => void }) {
  const { pending, run } = useAction();
  const can = useCan();
  const [bankId, setBankId] = useState(defaultBank || banks[0]?.id || 0);
  // Picking a bank card above selects that bank here too (keeps whatever else is typed).
  const [cardBank, setCardBank] = useState(defaultBank);
  if (defaultBank !== cardBank) {
    setCardBank(defaultBank);
    if (defaultBank) setBankId(defaultBank);
  }
  const [type, setType] = useState<EntryType>('Deposit');
  const [date, setDate] = useState(isoDate());
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [category, setCategory] = useState('');
  if (!banks.length) return <p className="p-5 text-sm text-slate-500">Add a bank first (the + Add Bank box above).</p>;
  const amt = Number(amount) || 0;
  // "Allowances" pays an employee: it opens the employee / allowance fields and links the withdrawal to their payroll.
  const offerAllowance = type === 'Withdrawal' && can('payroll', 'add');
  const toAllowance = offerAllowance && category === ALLOWANCES_CATEGORY;
  // "Salary Advance" pays an employee an advance: it opens the employee / amount fields and records it on their payroll.
  const toAdvance = offerAllowance && category === SALARY_ADVANCE_CATEGORY;

  const bankField = (
    <div>
      <label className={labelCls}>Bank *</label>
      <select required value={bankId} onChange={(e) => setBankId(Number(e.target.value))} className={inputCls}>
        {banks.map((b) => (
          <option key={b.id} value={b.id}>
            {bankLabel(b)} — {formatLKR(b.balance)}
          </option>
        ))}
      </select>
    </div>
  );

  const typeField = (
    <div>
      <label className={labelCls}>
        Type *{' '}
        <InfoTip>
          {type === 'Deposit'
            ? 'Money into the bank (cheque, transfer…). The Cash Ledger is not changed — to bank shop cash, use the Bank Ledger category in the Cash Ledger.'
            : 'Money taken out of the bank. The Cash Ledger is not changed.'}
        </InfoTip>
      </label>
      <div className="grid grid-cols-2 gap-1.5">
        {ENTRY_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setType(t);
              setCategory('');
            }}
            className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors ${type === t ? TYPE_CLS[t] + ' ring-2 ring-blue-500/20' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
          >
            {t}
          </button>
        ))}
      </div>
    </div>
  );

  // "Allowances", "Salary Advance" and "Supplier Payment" are added below as their own options, so they are never saved as a
  // plain withdrawal with no employee / supplier.
  const fitting = categories.filter(
    (c) => kindFitsType(c.kind, type) && c.name !== ALLOWANCES_CATEGORY && c.name !== SALARY_ADVANCE_CATEGORY && c.name !== SUPPLIER_PAYMENT_CATEGORY,
  );
  const offerSupplier = type === 'Withdrawal' && can('purchases', 'edit');
  const toSupplier = offerSupplier && category === SUPPLIER_PAYMENT_CATEGORY;
  const categoryField = (
    <div>
      <label className={labelCls}>
        {type === 'Deposit' ? 'Income Category' : 'Category'} {type === 'Withdrawal' && (fitting.length > 0 || offerAllowance) && '*'}
        {(toAllowance || toAdvance || (type === 'Withdrawal' && fitting.find((c) => c.name === category)?.kind === 'drawings')) && (
          <>
            {' '}
            <InfoTip>
              {toAllowance
                ? 'Pick the employee and allowance below — the withdrawal is linked to their payroll month and deducted from that salary.'
                : toAdvance
                  ? 'Pick the employee and amount below — the advance is paid from this bank and taken off their salary for the month of the date.'
                  : 'Owner drawings are not an expense — they don’t reduce net profit.'}
            </InfoTip>
          </>
        )}
      </label>
      {fitting.length || offerAllowance || offerSupplier ? (
        <select required={type === 'Withdrawal'} value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
          <option value="">{type === 'Deposit' ? '— Not income (transfer, loan…) —' : '— Select category —'}</option>
          {(['income', 'expense', 'drawings'] as const).map((k) => {
            const list = fitting.filter((c) => c.kind === k);
            const withAllowance = k === 'expense' && offerAllowance;
            const withSupplier = k === 'expense' && offerSupplier;
            return (
              (list.length > 0 || withAllowance || withSupplier) && (
                <optgroup key={k} label={BANK_CATEGORY_KIND_LABELS[k]}>
                  {list.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                  {withAllowance && <option value={ALLOWANCES_CATEGORY}>{ALLOWANCES_CATEGORY} (pay an employee)</option>}
                  {withAllowance && <option value={SALARY_ADVANCE_CATEGORY}>{SALARY_ADVANCE_CATEGORY} (pay an employee)</option>}
                  {withSupplier && <option value={SUPPLIER_PAYMENT_CATEGORY}>{SUPPLIER_PAYMENT_CATEGORY} (pay a supplier&apos;s bill)</option>}
                </optgroup>
              )
            );
          })}
        </select>
      ) : (
        <p className="text-[11px] text-slate-500">
          No {type === 'Deposit' ? 'income' : 'expense / drawings'} categories yet — add them in Settings → Bank Categories.
        </p>
      )}
    </div>
  );

  // Supplier payment: supplier, bill, method and amount — saved on the bill (Supplier Ledger) and withdrawn from this bank.
  if (toSupplier)
    return (
      <div className="space-y-3 p-5">
        {bankField}
        {typeField}
        {categoryField}
        <SupplierPaymentEntryForm key={bankId} ledger="bank" defaultBankId={bankId} onDone={onDone} onCancel={onDone} />
      </div>
    );

  // Allowances: employee, allowance type, date and amount — saved as a payment linked to the payroll record.
  if (toAllowance)
    return (
      <div className="space-y-3 p-5">
        {bankField}
        {typeField}
        {categoryField}
        <AllowancePaymentForm bankId={bankId} onDone={onDone} onCancel={onDone} />
      </div>
    );

  // Salary advance: employee, date and amount — saved as an advance on their payroll, paid from this bank.
  if (toAdvance)
    return (
      <div className="space-y-3 p-5">
        {bankField}
        {typeField}
        {categoryField}
        <SalaryAdvancePaymentForm bankId={bankId} onDone={onDone} onCancel={onDone} />
      </div>
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addBankEntry({ bankId, date, type, amount, note, category }), onDone);
      }}
      className="space-y-3 p-5"
    >
      {bankField}
      {typeField}
      {categoryField}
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
      {(() => {
        // Allowed, but say so: the bank will show a negative (overdrawn) balance.
        const b = banks.find((x) => x.id === bankId);
        const after = b ? Math.round((b.balance - amt) * 100) / 100 : 0;
        return (
          type === 'Withdrawal' &&
          b &&
          amt > 0 &&
          after < 0 && (
            <p className="-mt-1 text-[11px] text-amber-700">
              More than the {formatLKR(b.balance)} in {b.name} — its balance will be <strong className="text-rose-600">{formatLKR(after)}</strong> (overdrawn).
            </p>
          )
        );
      })()}
      <div>
        <label className={labelCls}>Description</label>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={150} placeholder="Optional — e.g. slip no." className={inputCls} />
      </div>
      <ModalFooter onCancel={onDone} submitLabel={`Save ${type}`} pending={pending} disabled={!amt} />
    </form>
  );
}

function BankForm({ bank, onClose }: { bank: Bank | null; onClose: () => void }) {
  const { pending, run } = useAction();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = formToObject(e.currentTarget);
        const input = { name: f.name, accountNo: f.accountNo, branch: f.branch, openingBalance: f.openingBalance };
        run(() => (bank ? updateBank(bank.id, input) : addBank(input)), onClose);
      }}
      className="space-y-3 p-6"
    >
      <div>
        <label className={labelCls}>Bank Name *</label>
        <input required name="name" maxLength={80} defaultValue={bank?.name} placeholder="e.g. Commercial Bank" className={inputCls} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Account No.</label>
          <input name="accountNo" maxLength={40} defaultValue={bank?.accountNo ?? ''} placeholder="e.g. 8001234567" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Branch</label>
          <input name="branch" maxLength={80} defaultValue={bank?.branch ?? ''} placeholder="e.g. Kuruwita" className={inputCls} />
        </div>
      </div>
      <div>
        <label className={labelCls}>
          Opening Balance (LKR) <InfoTip>The money already in this account before you start using the Bank Ledger.</InfoTip>
        </label>
        <input type="number" name="openingBalance" min={0} step="0.01" defaultValue={bank?.openingBalance ?? 0} className={inputCls} />
      </div>
      <ModalFooter onCancel={onClose} submitLabel={bank ? 'Save Bank' : 'Add Bank'} pending={pending} />
    </form>
  );
}
