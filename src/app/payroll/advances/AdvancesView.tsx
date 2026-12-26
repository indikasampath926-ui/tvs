'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowUpDown, CalendarDays, FileSpreadsheet, FileText, HandCoins, MinusCircle, Plus, Trash2 } from 'lucide-react';
import { addSalaryAdvance, addSalaryDeduction, deleteSalaryAdvance, deleteSalaryDeduction } from '@/actions/payroll';
import { useCan } from '@/components/Permissions';
import { usePaymentBanks } from '@/components/usePaymentBanks';
import { EmptyRow, btn, cardCls, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { downloadCsv } from '@/lib/csv';
import { formatLKR, isoDate, monthLabel } from '@/lib/format';
import { downloadTablePdf } from '@/lib/tablePdf';
import type { AdvancesPageData, SalaryPayMethod } from '@/lib/types';

type SortKey = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc' | 'name';
const SORTS: [SortKey, string][] = [
  ['date-desc', 'Date: newest first'],
  ['date-asc', 'Date: oldest first'],
  ['amount-desc', 'Amount: high to low'],
  ['amount-asc', 'Amount: low to high'],
  ['name', 'Employee: A to Z'],
];
const filterCls =
  'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none disabled:opacity-50';
const exportBtnCls =
  'inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50';

/**
 * Staff & Payroll → Advances & Deductions, for a month:
 *  - Salary advances: money paid to an employee now — from the Cash Ledger or a bank (Bank Ledger withdrawal) — and
 *    taken off that month's salary.
 *  - Deductions: amounts taken off the salary (fine, damage, loan recovery …); nothing is paid out, so no ledger changes.
 * Both are locked once that month's salary is paid.
 */
export function AdvancesView({ data }: { data: AdvancesPageData }) {
  const router = useRouter();
  const { month, staff, advances, deductions } = data;
  const can = useCan();
  const canAdd = can('payroll', 'add');
  const canDelete = can('payroll', 'delete');
  const staffById = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);
  const open = staff.filter((s) => !s.salaryPaid);
  const sum = (list: { amount: number }[]) => list.reduce((t, x) => t + x.amount, 0);

  // Filters and sort order (apply to both lists, the summary and the export).
  const [staffF, setStaffF] = useState(0);
  const [kindF, setKindF] = useState<'' | 'advances' | 'deductions'>('');
  const [methodF, setMethodF] = useState<'' | SalaryPayMethod>('');
  const [sort, setSort] = useState<SortKey>('date-desc');
  const filtered = staffF || kindF || methodF;
  const nameOf = (id: number) => staffById.get(id)?.name ?? '';
  const order = <T extends { date: string; amount: number; staffId: number; id: number }>(list: T[]) =>
    [...list].sort((a, b) => {
      switch (sort) {
        case 'date-asc':
          return a.date.localeCompare(b.date) || a.id - b.id;
        case 'amount-desc':
          return b.amount - a.amount;
        case 'amount-asc':
          return a.amount - b.amount;
        case 'name':
          return nameOf(a.staffId).localeCompare(nameOf(b.staffId)) || a.date.localeCompare(b.date);
        default:
          return b.date.localeCompare(a.date) || b.id - a.id;
      }
    });
  const shownAdvances = order(
    kindF === 'deductions' ? [] : advances.filter((a) => (!staffF || a.staffId === staffF) && (!methodF || a.method === methodF)),
  );
  // "Paid from" only applies to advances — deductions are not paid out.
  const shownDeductions = order(kindF === 'advances' || methodF ? [] : deductions.filter((d) => !staffF || d.staffId === staffF));

  // Per employee: what comes off the salary this month (of the records shown).
  const perStaff = staff
    .map((s) => ({
      ...s,
      advances: sum(shownAdvances.filter((a) => a.staffId === s.id)),
      deductions: sum(shownDeductions.filter((d) => d.staffId === s.id)),
    }))
    .filter((s) => s.advances > 0 || s.deductions > 0)
    .sort((a, b) =>
      sort === 'amount-desc'
        ? b.advances + b.deductions - (a.advances + a.deductions)
        : sort === 'amount-asc'
          ? a.advances + a.deductions - (b.advances + b.deductions)
          : a.name.localeCompare(b.name),
    );

  // The report: every advance and deduction shown, in the chosen order, then the totals per employee.
  const report = () => {
    const lines = order([
      ...shownAdvances.map((a) => ({ ...a, kind: 'Advance', detail: a.method === 'Bank' ? `Bank - ${a.bankName ?? 'bank'}` : 'Cash Ledger', text: a.note ?? '' })),
      ...shownDeductions.map((d) => ({ ...d, kind: 'Deduction', detail: 'Not paid out', text: d.reason })),
    ]);
    const filterText = [
      staffF && `Employee: ${nameOf(staffF)}`,
      kindF && `Showing: ${kindF === 'advances' ? 'Advances only' : 'Deductions only'}`,
      methodF && `Paid from: ${methodF === 'Bank' ? 'Bank Ledger' : 'Cash Ledger'}`,
    ]
      .filter(Boolean)
      .join(' | ');
    return {
      name: `advances-deductions-${month}`,
      title: `Salary Advances & Deductions - ${monthLabel(month)}`,
      subtitle: filterText || 'All employees',
      columns: [
        { label: 'Date', w: 11 },
        { label: 'Employee', w: 20 },
        { label: 'Emp. No.', w: 9 },
        { label: 'Type', w: 10 },
        { label: 'Paid From', w: 14 },
        { label: 'Note / Reason', w: 24 },
        { label: 'Amount (LKR)', w: 12, right: true },
      ],
      rows: lines.map((l) => [
        l.date,
        nameOf(l.staffId),
        staffById.get(l.staffId)?.employeeNo ?? '',
        l.kind,
        l.detail,
        l.text,
        l.amount.toFixed(2),
      ]),
      summary: [
        ...perStaff.map((s): [string, string] => [
          `${s.name}: advances ${formatLKR(s.advances)} + deductions ${formatLKR(s.deductions)}`,
          formatLKR(s.advances + s.deductions),
        ]),
        ['Total salary advances', formatLKR(sum(shownAdvances))] as [string, string],
        ['Total deductions', formatLKR(sum(shownDeductions))] as [string, string],
        ['Total off the salaries', formatLKR(sum(shownAdvances) + sum(shownDeductions))] as [string, string],
      ],
    };
  };
  const exportExcel = () => {
    const r = report();
    downloadCsv(`${r.name}.csv`, [[r.title], [r.subtitle], [], r.columns.map((c) => c.label), ...r.rows, [], ...r.summary]);
  };
  const exportPdf = () => {
    const r = report();
    void downloadTablePdf({ ...r, filename: `${r.name}.pdf`, landscape: true });
  };

  return (
    <div className="space-y-4">
      {/* Month bar — compact */}
      <div className={`${cardCls} inline-flex max-w-full flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5`}>
        <div className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-slate-400" />
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && router.push(`/payroll/advances?month=${e.target.value}`)}
            className={`${inputCls} w-40 py-1.5 text-xs`}
          />
        </div>
        <p className="text-xs text-slate-500">
          Advances <strong className="text-rose-700">{formatLKR(sum(advances))}</strong> • Deductions{' '}
          <strong className="text-rose-700">{formatLKR(sum(deductions))}</strong>
        </p>
      </div>

      {/* Filters, sort and export */}
      <div className="flex flex-wrap items-center gap-2">
        <select value={staffF} onChange={(e) => setStaffF(Number(e.target.value))} className={filterCls} title="Employee">
          <option value={0}>All employees</option>
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select value={kindF} onChange={(e) => setKindF(e.target.value as typeof kindF)} className={filterCls} title="Show">
          <option value="">Advances &amp; deductions</option>
          <option value="advances">Advances only</option>
          <option value="deductions">Deductions only</option>
        </select>
        <select
          value={methodF}
          onChange={(e) => setMethodF(e.target.value as typeof methodF)}
          disabled={kindF === 'deductions'}
          className={filterCls}
          title="Advances paid from"
        >
          <option value="">Paid from: any</option>
          <option value="Cash">Paid from: Cash Ledger</option>
          <option value="Bank">Paid from: Bank Ledger</option>
        </select>
        <div className="flex items-center gap-1.5">
          <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className={filterCls} title="Sort by">
            {SORTS.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {filtered && (
          <button
            type="button"
            onClick={() => {
              setStaffF(0);
              setKindF('');
              setMethodF('');
            }}
            className="text-xs font-medium text-blue-600 hover:underline"
          >
            Clear filter
          </button>
        )}
        <div className="flex gap-1.5 sm:ml-auto">
          <button type="button" onClick={exportExcel} title="Download for Excel (CSV)" className={exportBtnCls}>
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" /> Excel
          </button>
          <button type="button" onClick={exportPdf} title="Download as PDF" className={exportBtnCls}>
            <FileText className="h-3.5 w-3.5 text-rose-600" /> PDF
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Salary advances — paid now from the Cash Ledger or a bank */}
        <div className={`${cardCls} overflow-hidden`}>
          <div className="flex items-center gap-2 border-b border-slate-200 bg-rose-50/40 px-4 py-3">
            <HandCoins className="h-4 w-4 text-rose-600" />
            <h3 className="text-sm font-semibold text-slate-900">Salary Advances</h3>
          </div>
          {canAdd && <AdvanceForm month={month} staff={open} />}
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Employee</th>
                <th className="px-4 py-2.5">Paid From</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
                {canDelete && <th className="w-10" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shownAdvances.length === 0 && (
                <EmptyRow colSpan={canDelete ? 5 : 4}>{filtered ? 'No advances match the filter.' : `No advances for ${monthLabel(month)}.`}</EmptyRow>
              )}
              {shownAdvances.map((a) => {
                const s = staffById.get(a.staffId);
                return (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2 text-xs whitespace-nowrap text-slate-600">{a.date}</td>
                    <td className="px-4 py-2">
                      <div className="font-medium text-slate-800">{s?.name ?? '—'}</div>
                      {a.note && <div className="text-[11px] text-slate-500">{a.note}</div>}
                    </td>
                    <td className="px-4 py-2 text-xs">
                      <span className={`rounded px-1.5 py-0.5 font-semibold ${a.method === 'Bank' ? 'bg-blue-50 text-blue-700' : 'bg-amber-50 text-amber-700'}`}>
                        {a.method === 'Bank' ? `Bank — ${a.bankName ?? 'bank'}` : 'Cash Ledger'}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-right font-semibold whitespace-nowrap text-rose-700">{formatLKR(a.amount)}</td>
                    {canDelete && (
                      <td className="px-2 py-2 text-right">
                        <DeleteButton
                          locked={s?.salaryPaid}
                          confirmText={`Delete the ${formatLKR(a.amount)} advance to ${s?.name} on ${a.date}?${a.method === 'Bank' && a.bankName ? `\n\nIts withdrawal from ${a.bankName} is taken off the Bank Ledger too.` : '\n\nThe cash comes back in the Cash Ledger.'}`}
                          onDelete={() => deleteSalaryAdvance(a.id)}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Deductions — taken off the salary, nothing paid out */}
        <div className={`${cardCls} overflow-hidden`}>
          <div className="flex items-center gap-2 border-b border-slate-200 bg-amber-50/40 px-4 py-3">
            <MinusCircle className="h-4 w-4 text-amber-600" />
            <h3 className="text-sm font-semibold text-slate-900">Deductions</h3>
          </div>
          {canAdd && <DeductionForm month={month} staff={open} />}
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Employee</th>
                <th className="px-4 py-2.5">Reason</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
                {canDelete && <th className="w-10" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shownDeductions.length === 0 && (
                <EmptyRow colSpan={canDelete ? 5 : 4}>{filtered ? 'No deductions match the filter.' : `No deductions for ${monthLabel(month)}.`}</EmptyRow>
              )}
              {shownDeductions.map((d) => {
                const s = staffById.get(d.staffId);
                return (
                  <tr key={d.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2 text-xs whitespace-nowrap text-slate-600">{d.date}</td>
                    <td className="px-4 py-2 font-medium text-slate-800">{s?.name ?? '—'}</td>
                    <td className="px-4 py-2 text-xs text-slate-600">{d.reason}</td>
                    <td className="px-4 py-2 text-right font-semibold whitespace-nowrap text-rose-700">{formatLKR(d.amount)}</td>
                    {canDelete && (
                      <td className="px-2 py-2 text-right">
                        <DeleteButton
                          locked={s?.salaryPaid}
                          confirmText={`Delete the ${formatLKR(d.amount)} deduction from ${s?.name}'s pay (${d.reason})?`}
                          onDelete={() => deleteSalaryDeduction(d.id)}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* What comes off each salary this month */}
      {perStaff.length > 0 && (
        <div className={`${cardCls} overflow-hidden`}>
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-2.5">Employee</th>
                <th className="px-4 py-2.5 text-right">Advances</th>
                <th className="px-4 py-2.5 text-right">Deductions</th>
                <th className="px-4 py-2.5 text-right">Off the Salary</th>
                <th className="px-4 py-2.5">Salary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {perStaff.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-2 font-medium text-slate-800">
                    {s.name}
                    {s.employeeNo && <span className="ml-1.5 font-mono text-[11px] text-slate-400">{s.employeeNo}</span>}
                  </td>
                  <td className="px-4 py-2 text-right whitespace-nowrap text-slate-700">{formatLKR(s.advances)}</td>
                  <td className="px-4 py-2 text-right whitespace-nowrap text-slate-700">{formatLKR(s.deductions)}</td>
                  <td className="px-4 py-2 text-right font-bold whitespace-nowrap text-rose-700">- {formatLKR(s.advances + s.deductions)}</td>
                  <td className="px-4 py-2 text-xs">
                    {s.salaryPaid ? <span className="text-emerald-700">Paid — locked</span> : <span className="text-amber-700">Not paid yet</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

type OpenStaff = AdvancesPageData['staff'];

/** A date in the month: today if it is this month, else the 1st. */
function useMonthDate(month: string) {
  const today = isoDate();
  const first = `${month}-01`;
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const [date, setDate] = useState(today.startsWith(month) ? today : first);
  return { date, setDate, first, last };
}

function StaffSelect({ staff, value, onChange }: { staff: OpenStaff; value: number; onChange: (id: number) => void }) {
  return (
    <select required value={value} onChange={(e) => onChange(Number(e.target.value))} className={inputCls}>
      <option value={0}>— Select employee —</option>
      {staff.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
          {s.employeeNo ? ` (${s.employeeNo})` : ''}
        </option>
      ))}
    </select>
  );
}

/** Pay an advance now: from the Cash Ledger or a bank (Bank Ledger withdrawal); taken off the month's salary. */
function AdvanceForm({ month, staff }: { month: string; staff: OpenStaff }) {
  const { pending, run } = useAction();
  const banks = usePaymentBanks();
  const { date, setDate, first, last } = useMonthDate(month);
  const [staffId, setStaffId] = useState(0);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [method, setMethod] = useState<SalaryPayMethod>('Cash');
  const [bankId, setBankId] = useState(0);
  const bank = bankId || (banks.length === 1 ? banks[0].id : 0);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => addSalaryAdvance(staffId, date, amount, note, { method, bankId: method === 'Bank' ? bank : null }),
          () => {
            setAmount('');
            setNote('');
          },
        );
      }}
      className="space-y-3 border-b border-slate-200 p-4"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Employee *</label>
          <StaffSelect staff={staff} value={staffId} onChange={setStaffId} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={labelCls}>Date *</label>
            <input type="date" required min={first} max={last} value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Amount (LKR) *</label>
            <input type="number" required min={1} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={inputCls} />
          </div>
        </div>
      </div>
      <div>
        <label className={labelCls}>
          Paid From *{' '}
          <InfoTip>
            {method === 'Cash'
              ? 'Shown in the Cash Ledger as a Salary Advance — cash in hand goes down.'
              : 'A Bank Ledger withdrawal (category Salary Advance) from that bank — cash in hand is not changed.'}
          </InfoTip>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          {(['Cash', 'Bank'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMethod(m)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${method === m ? 'border-rose-400 bg-rose-50 text-rose-800 ring-2 ring-rose-400/20' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
            >
              {m === 'Cash' ? 'Cash Ledger' : 'Bank Ledger'}
            </button>
          ))}
          {method === 'Bank' &&
            (banks.length ? (
              <select required value={bank} onChange={(e) => setBankId(Number(e.target.value))} className={`${inputCls} w-auto py-1.5 text-xs`}>
                <option value={0}>— Pick the bank —</option>
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-[11px] text-rose-600">No banks yet — add one in the Bank Ledger.</span>
            ))}
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <label className={labelCls}>Note</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} placeholder="Optional" className={inputCls} />
        </div>
        <button type="submit" disabled={pending || !staffId || !Number(amount) || (method === 'Bank' && !bank)} className={btn('danger')}>
          <Plus className="h-4 w-4" /> Pay Advance
        </button>
      </div>
      {staff.length === 0 && <p className="text-[11px] text-slate-500">Every salary for {monthLabel(month)} is paid — that month is locked.</p>}
    </form>
  );
}

/** Take an amount off the month's salary — nothing is paid out, so no ledger changes. */
function DeductionForm({ month, staff }: { month: string; staff: OpenStaff }) {
  const { pending, run } = useAction();
  const { date, setDate, first, last } = useMonthDate(month);
  const [staffId, setStaffId] = useState(0);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => addSalaryDeduction(staffId, date, amount, reason),
          () => {
            setAmount('');
            setReason('');
          },
        );
      }}
      className="space-y-3 border-b border-slate-200 p-4"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Employee *</label>
          <StaffSelect staff={staff} value={staffId} onChange={setStaffId} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={labelCls}>Date *</label>
            <input type="date" required min={first} max={last} value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Amount (LKR) *</label>
            <input type="number" required min={1} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={inputCls} />
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <label className={labelCls}>
            Reason * <InfoTip>Taken off the {monthLabel(month)} net pay — no money is paid out, so neither ledger changes.</InfoTip>
          </label>
          <input
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={150}
            placeholder="e.g. Damaged part, loan recovery, shortage"
            className={inputCls}
          />
        </div>
        <button type="submit" disabled={pending || !staffId || !Number(amount) || !reason.trim()} className={btn('primary')}>
          <Plus className="h-4 w-4" /> Add Deduction
        </button>
      </div>
    </form>
  );
}

function DeleteButton({ locked, confirmText, onDelete }: { locked?: boolean; confirmText: string; onDelete: () => ReturnType<typeof deleteSalaryAdvance> }) {
  const { pending, run } = useAction();
  return (
    <button
      type="button"
      title={locked ? "That month's salary is paid — locked" : 'Delete'}
      disabled={pending || locked}
      onClick={() => confirm(confirmText) && run(onDelete)}
      className="text-rose-400 hover:text-rose-700 disabled:opacity-30"
    >
      <Trash2 className="h-4 w-4" />
    </button>
  );
}
