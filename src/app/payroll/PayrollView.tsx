'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Printer, Trash2, UserPlus } from 'lucide-react';
import {
  addSalaryAdvance,
  addStaff,
  deleteSalaryAdvance,
  markSalaryPaid,
  markStaffResigned,
  savePayroll,
  setStaffEmployeeNo,
  setStaffLaborPct,
} from '@/actions/payroll';
import { TotalRow } from '@/components/DocItemsTable';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, formToObject, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { useBusiness } from '@/components/BusinessProfile';
import { formatDateTime, formatLKR, isoDate, monthLabel } from '@/lib/format';
import { PAY_BASES, calcNetSalary, type PayBasis } from '@/lib/payroll';
import { STAFF_DESIGNATIONS, type PayrollRow, type SalaryAdvance, type SalaryDeduction, type SalaryPayMethod } from '@/lib/types';
import { usePaymentBanks } from '@/components/usePaymentBanks';

export function PayrollView({
  month,
  rows,
  advances,
  deductions,
}: {
  month: string;
  rows: PayrollRow[];
  advances: SalaryAdvance[];
  deductions: SalaryDeduction[];
}) {
  const router = useRouter();
  const [addOpen, setAddOpen] = useState(false);
  const [slipId, setSlipId] = useState<number | null>(null);
  const { pending, run } = useAction();
  const slip = rows.find((r) => r.staffId === slipId) ?? null;

  const total = rows.reduce((s, r) => s + calcNetSalary(r).net, 0);
  const unpaid = rows.filter((r) => !r.isPaid).reduce((s, r) => s + calcNetSalary(r).net, 0);

  return (
    <>
      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center`}>
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Mechanic & Workshop Staff Payroll ({monthLabel(month)})</h2>
            <p className="text-xs text-slate-500">
              Total net payroll: <strong className="text-slate-900">{formatLKR(total)}</strong> • Still to pay:{' '}
              <strong className="text-amber-700">{formatLKR(unpaid)}</strong>
            </p>
          </div>
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && router.push(`/payroll?month=${e.target.value}`)}
            className={`${inputCls} w-auto py-1.5 text-xs`}
          />
        </div>
        <button onClick={() => setAddOpen(true)} className={`${btn('primary')} self-start sm:self-auto`}>
          <UserPlus className="h-4 w-4" /> Add Mechanic / Staff
        </button>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3 whitespace-nowrap">Emp. No.</th>
                <th className="px-4 py-3">Staff Member</th>
                <th className="px-4 py-3">Base Salary</th>
                <th className="px-4 py-3">OT Pay</th>
                <th className="px-4 py-3" title="Allowances assigned in the Allowances tab">
                  Allowances
                </th>
                <th className="px-4 py-3">Labour Earned</th>
                <th className="px-4 py-3">Job Bonus</th>
                <th className="px-4 py-3">Advances</th>
                <th className="px-4 py-3" title="Added in the Advances & Deductions tab">
                  Deductions
                </th>
                <th className="px-4 py-3">Net Payable</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {rows.length === 0 && <EmptyRow colSpan={12}>No staff members yet.</EmptyRow>}
              {rows.map((s) => {
                const { otPay, net } = calcNetSalary(s);
                return (
                  <tr key={s.staffId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5 font-mono text-xs font-semibold whitespace-nowrap text-slate-700">
                      {s.employeeNo || <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-900">{s.name}</div>
                      <div className="text-xs text-slate-500">
                        {s.role} • {s.workingDays} days
                        {s.payBasis === 'Daily' && (
                          <span className="ml-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">Daily paid</span>
                        )}
                        {s.laborPct !== null && (
                          <span className="ml-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">Labour {s.laborPct}%</span>
                        )}
                        {(s.partsSales > 0 || /cashier/i.test(s.role)) && (
                          <span
                            title={`Parts sales rung up as cashier in ${monthLabel(month)}`}
                            className="ml-1 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700"
                          >
                            Sold {s.partsSold} part{s.partsSold === 1 ? '' : 's'} · {s.partsSales} sale{s.partsSales === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-slate-700">
                      {formatLKR(s.baseSalary)}
                      {s.payBasis === 'Daily' && (
                        <div className="text-[11px] text-slate-500">
                          {formatLKR(s.rate)}/day × {s.workingDays}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap text-slate-600">
                      {formatLKR(otPay)} <span className="text-slate-400">({s.overtimeHours}h)</span>
                    </td>
                    <td
                      className="px-4 py-3.5 font-medium whitespace-nowrap text-emerald-700"
                      title={
                        s.allowances.map((a) => `${a.name}: ${formatLKR(a.amount)}${a.paid ? ` (${formatLKR(a.paid)} paid separately)` : ''}`).join('\n') ||
                        'No allowances'
                      }
                    >
                      + {formatLKR(s.allowanceTotal)}
                      {s.allowancesPaid > 0 && <div className="text-[11px] font-normal text-rose-600">- {formatLKR(s.allowancesPaid)} paid already</div>}
                    </td>
                    <td
                      className="px-4 py-3.5 font-medium whitespace-nowrap text-emerald-700"
                      title={
                        s.laborMode
                          ? `Set in Incentive → Labour Charges Incentive (labour charges this month: ${formatLKR(s.laborCharges)})`
                          : 'Labour charges credited on invoices and job cards this month'
                      }
                    >
                      + {formatLKR(s.laborEarnings)}
                      {s.laborMode && (
                        <div className="text-[11px] font-normal text-slate-500">
                          <span className="rounded bg-blue-50 px-1 py-0.5 text-[10px] font-semibold text-blue-700">Manual</span> charges {formatLKR(s.laborCharges)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 font-medium whitespace-nowrap text-emerald-700">+ {formatLKR(s.commissionBonus)}</td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-rose-600">- {formatLKR(s.advances)}</td>
                    <td
                      className="px-4 py-3.5 whitespace-nowrap text-rose-600"
                      title={deductions
                        .filter((d) => d.staffId === s.staffId)
                        .map((d) => `${d.date} ${d.reason}: ${formatLKR(d.amount)}`)
                        .join('\n')}
                    >
                      - {formatLKR(s.deductions)}
                    </td>
                    <td className="px-4 py-3.5 font-bold whitespace-nowrap text-slate-900">{formatLKR(net)}</td>
                    <td className="px-4 py-3.5">
                      <Badge cls={s.isPaid ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-800'}>
                        {s.isPaid ? 'Salary Paid' : 'Pending'}
                      </Badge>
                      {s.isPaid && s.payMethod && (
                        <div className="mt-0.5 text-[11px] text-slate-500">{s.payMethod === 'Bank' ? `from ${s.bankName ?? 'bank'}` : 'in cash'}</div>
                      )}
                    </td>
                    <td className="space-x-1.5 px-4 py-3.5 text-right whitespace-nowrap">
                      <button onClick={() => setSlipId(s.staffId)} className={btn('secondary', 'sm')}>
                        {s.isPaid ? 'Payslip' : 'Adjust / Payslip'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add New Workshop Staff / Mechanic">
        <AddStaffForm onClose={() => setAddOpen(false)} />
      </Modal>
      <Modal
        open={!!slip}
        onClose={() => setSlipId(null)}
        title={`Payroll Adjustment & Payslip — ${slip?.name ?? ''}`}
        actions={
          <button onClick={() => window.print()} className={btn('dark', 'sm')}>
            <Printer className="h-3.5 w-3.5" /> Print Payslip
          </button>
        }
      >
        {slip && (
          <Payslip
            key={`${slip.staffId}-${month}`}
            row={slip}
            month={month}
            advances={advances.filter((a) => a.staffId === slip.staffId)}
            deductions={deductions.filter((d) => d.staffId === slip.staffId)}
            onClose={() => setSlipId(null)}
          />
        )}
      </Modal>
    </>
  );
}

function Payslip({
  row,
  month,
  advances,
  deductions,
  onClose,
}: {
  row: PayrollRow;
  month: string;
  advances: SalaryAdvance[];
  deductions: SalaryDeduction[];
  onClose: () => void;
}) {
  const biz = useBusiness();
  const { pending, run } = useAction();
  const { otPay, gross, net } = calcNetSalary(row);
  // Allowance amounts typed on the payslip (start at this month's amounts).
  const [allow, setAllow] = useState<Record<number, string>>(() => Object.fromEntries(row.allowances.map((a) => [a.allowanceId, String(a.amount)])));
  return (
    <div className="space-y-4 p-6">
      {!row.isPaid && (
        <form
          key={`${row.staffId}-${month}`}
          onSubmit={(e) => {
            e.preventDefault();
            const f = formToObject(e.currentTarget);
            run(() =>
              savePayroll(row.staffId, month, {
                workingDays: f.workingDays,
                overtimeHours: f.overtimeHours,
                commissionBonus: f.commissionBonus,
                allowances: row.allowances.map((a) => ({ allowanceId: a.allowanceId, amount: allow[a.allowanceId] ?? a.amount })),
              }),
            );
          }}
          className="no-print space-y-3 rounded-lg border border-slate-200 p-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Working Days</label>
              <input type="number" min={0} max={31} step="0.5" name="workingDays" defaultValue={row.workingDays} className={inputCls} />
              {row.payBasis === 'Daily' && <p className="mt-1 text-[11px] text-slate-500">Paid {formatLKR(row.rate)} for each day — save to update the pay.</p>}
            </div>
            <div>
              <label className={labelCls}>Overtime Hours</label>
              <input type="number" min={0} step="0.5" name="overtimeHours" defaultValue={row.overtimeHours} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Job Commission / Bonus (LKR)</label>
              <input type="number" min={0} name="commissionBonus" defaultValue={row.commissionBonus} className={inputCls} />
            </div>
          </div>
          {row.allowances.length > 0 && (
            <div className="space-y-2 border-t border-slate-100 pt-3">
              <p className="text-xs font-semibold text-slate-700">Allowances this month</p>
              <div className="grid grid-cols-2 gap-3">
                {row.allowances.map((a) => (
                  <div key={a.allowanceId}>
                    <label className={labelCls}>{a.name} (LKR)</label>
                    <input
                      type="number"
                      min={a.paid}
                      step="0.01"
                      value={allow[a.allowanceId] ?? ''}
                      onChange={(e) => setAllow({ ...allow, [a.allowanceId]: e.target.value })}
                      className={inputCls}
                    />
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {a.paid > 0 && <span className="mr-1.5 text-rose-600">{formatLKR(a.paid)} paid already ·</span>}
                      Default {formatLKR(a.defaultAmount)}
                      {Number(allow[a.allowanceId] ?? a.amount) !== a.defaultAmount && (
                        <button
                          type="button"
                          onClick={() => setAllow({ ...allow, [a.allowanceId]: String(a.defaultAmount) })}
                          className="ml-1.5 font-medium text-blue-600 hover:underline"
                        >
                          use default
                        </button>
                      )}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
          <ModalFooter onCancel={onClose} submitLabel="Update Calculations" pending={pending} />
        </form>
      )}

      {!row.isPaid && <PaySalaryPanel row={row} month={month} net={net} />}
      <EmployeeNoPanel key={`emp-${row.staffId}`} row={row} />
      <LaborPctPanel key={`pct-${row.staffId}`} row={row} />
      <AdvancesPanel row={row} month={month} advances={advances} />
      <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-100 bg-rose-50/30 p-3">
        <p className="flex items-center gap-1.5 text-xs text-slate-600">
          Left the workshop?
          <InfoTip>
            Mark as resigned to remove {row.name} from payroll and mechanic lists.{' '}
            {row.employeeNo ? `Employee No. ${row.employeeNo} stays with them and is never reused.` : ''}
          </InfoTip>
        </p>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            confirm(
              `Mark ${row.name} as resigned? They will no longer show in payroll or mechanic lists. If they join again, add them with a new Employee No.`,
            ) && run(() => markStaffResigned(row.staffId), onClose)
          }
          className={btn('danger', 'sm')}
        >
          Mark as Resigned
        </button>
      </div>

      <div id="printable-area" className="space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h4 className="font-bold text-slate-900">{biz.name} — Employee Payslip</h4>
            <p className="text-xs text-slate-500">
              {row.employeeNo ? `${row.employeeNo} • ` : ''}
              {row.name} • {row.role} • Period: {monthLabel(month)}
            </p>
            {row.isPaid && (
              <p className="text-xs text-emerald-700">
                Paid on {formatDateTime(row.paidAt)}
                {row.payMethod === 'Bank' ? ` from ${row.bankName ?? 'bank'}` : row.payMethod === 'Cash' ? ' in cash' : ''}
              </p>
            )}
          </div>
          <span className="text-sm font-bold text-emerald-700">Net Pay: {formatLKR(net)}</span>
        </div>
        <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
          <TotalRow
            label={
              row.payBasis === 'Daily'
                ? `Daily Salary (${row.workingDays} days @ ${formatLKR(row.rate)}/day):`
                : `Basic Monthly Salary (${row.workingDays} working days):`
            }
            value={formatLKR(row.baseSalary)}
            className=""
          />
          <TotalRow label={`Overtime (${row.overtimeHours} hrs @ ${formatLKR(row.overtimeRate)}/hr):`} value={formatLKR(otPay)} className="" />
          {row.allowances.map((a) => (
            <TotalRow key={a.allowanceId} label={`${a.name} Allowance:`} value={`+ ${formatLKR(a.amount)}`} className="text-emerald-700" />
          ))}
          <TotalRow
            label={
              row.laborMode
                ? `Labour Earned (Labour Charges Incentive${row.laborMode === 'pct' ? `, of ${formatLKR(row.laborCharges)}` : ''}):`
                : 'Labour Earned (invoiced jobs this month):'
            }
            value={`+ ${formatLKR(row.laborEarnings)}`}
            className="text-emerald-700"
          />
          <TotalRow label="Job Commissions & Bonus:" value={`+ ${formatLKR(row.commissionBonus)}`} className="text-emerald-700" />
          <TotalRow label="Gross Earnings:" value={formatLKR(gross)} className="border-t border-slate-200 pt-1.5 font-medium" />
          <TotalRow label="Less: Salary Advances:" value={`- ${formatLKR(row.advances)}`} className="text-rose-600" />
          {(advances.length > 0 || row.typedAdvance > 0) && (
            <div className="space-y-0.5 pl-3 text-[11px] text-slate-500">
              {row.typedAdvance > 0 && <TotalRow label="• Earlier entry" value={formatLKR(row.typedAdvance)} />}
              {advances.map((a) => (
                <TotalRow key={a.id} label={`• ${a.date}${a.note ? ` — ${a.note}` : ''}`} value={formatLKR(a.amount)} />
              ))}
            </div>
          )}
          {row.allowancesPaid > 0 && (
            <>
              <TotalRow label="Less: Allowances paid separately:" value={`- ${formatLKR(row.allowancesPaid)}`} className="text-rose-600" />
              <div className="space-y-0.5 pl-3 text-[11px] text-slate-500">
                {row.allowances
                  .filter((a) => a.paid > 0)
                  .map((a) => (
                    <TotalRow key={a.allowanceId} label={`• ${a.name}`} value={formatLKR(a.paid)} />
                  ))}
              </div>
            </>
          )}
          {row.deductions > 0 && (
            <>
              <TotalRow label="Less: Deductions:" value={`- ${formatLKR(row.deductions)}`} className="text-rose-600" />
              <div className="space-y-0.5 pl-3 text-[11px] text-slate-500">
                {deductions.map((d) => (
                  <TotalRow key={d.id} label={`• ${d.date} — ${d.reason}`} value={formatLKR(d.amount)} />
                ))}
              </div>
            </>
          )}
          <TotalRow label="Net Take-Home Salary:" value={formatLKR(net)} className="border-t border-slate-200 pt-2 text-sm font-bold text-slate-900" />
        </div>
        {/* Cashier's counter sales this month (information only — not part of the pay). */}
        {(row.partsSales > 0 || /cashier/i.test(row.role)) && (
          <div className="space-y-1.5 rounded-lg border border-blue-100 bg-blue-50/50 p-4 text-xs">
            <p className="text-[10px] font-semibold tracking-wider text-blue-700 uppercase">Parts Sales as Cashier — {monthLabel(month)}</p>
            <TotalRow label="Parts sold:" value={`${row.partsSold} part${row.partsSold === 1 ? '' : 's'}`} className="font-medium text-slate-800" />
            <TotalRow label="Sales (bills):" value={`${row.partsSales} sale${row.partsSales === 1 ? '' : 's'}`} className="font-medium text-slate-800" />
            <TotalRow label="Sales value:" value={formatLKR(row.partsSalesValue)} className="border-t border-blue-100 pt-1.5 font-bold text-blue-800" />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Pay the salary: in Cash (it shows in the Cash Ledger as a Salary Payment) or from a Bank (a Bank Ledger withdrawal,
 * category "Salaries", not counted as cash). The payslip is then locked.
 */
function PaySalaryPanel({ row, month, net }: { row: PayrollRow; month: string; net: number }) {
  const { pending, run } = useAction();
  const banks = usePaymentBanks();
  const [method, setMethod] = useState<SalaryPayMethod>('Cash');
  const [bankId, setBankId] = useState(0);
  const bank = bankId || (banks.length === 1 ? banks[0].id : 0);
  const bankName = banks.find((b) => b.id === bank)?.label;
  return (
    <div className="no-print space-y-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
      <p className="text-xs text-emerald-900">
        Net pay for {monthLabel(month)}: <strong>{formatLKR(net)}</strong> — record it once the salary is handed over.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-emerald-900">Paid by</span>
        {(['Cash', 'Bank'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMethod(m)}
            className={`rounded-lg border px-3 py-1 text-xs font-semibold ${method === m ? 'border-emerald-500 bg-white text-emerald-800 ring-2 ring-emerald-500/20' : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-white'}`}
          >
            {m === 'Cash' ? 'Cash' : 'Bank'}
          </button>
        ))}
        {method === 'Bank' &&
          (banks.length ? (
            <select value={bank} onChange={(e) => setBankId(Number(e.target.value))} className={`${inputCls} w-auto py-1 text-xs`}>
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
        <button
          type="button"
          disabled={pending || (method === 'Bank' && !bank)}
          onClick={() =>
            confirm(
              `Pay ${row.name}'s ${monthLabel(month)} salary of ${formatLKR(net)} ${method === 'Bank' ? `from ${bankName}` : 'in cash'}? The payslip will be locked.`,
            ) && run(() => markSalaryPaid(row.staffId, month, { method, bankId: method === 'Bank' ? bank : null }))
          }
          className={`${btn('success', 'sm')} sm:ml-auto`}
        >
          Mark Salary as Paid
        </button>
      </div>
      <p className="text-[11px] text-emerald-800">
        {method === 'Cash'
          ? 'Cash: shown in the Cash Ledger as a Salary Payment (cash in hand goes down).'
          : 'Bank: recorded in the Bank Ledger as a withdrawal (category Salaries) from that bank — cash in hand is not changed.'}
      </p>
    </div>
  );
}

/** Staff-level setting: the employee number (optional, unique). */
function EmployeeNoPanel({ row }: { row: PayrollRow }) {
  const { pending, run } = useAction();
  const saved = row.employeeNo ?? '';
  const [no, setNo] = useState(saved);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => setStaffEmployeeNo(row.staffId, no));
      }}
      className="no-print flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-slate-50/60 p-4"
    >
      <div className="min-w-40 flex-1">
        <label className={labelCls}>
          Employee No. <InfoTip>Each number is used once — a changed or resigned employee&apos;s number is never given out again.</InfoTip>
        </label>
        <input value={no} onChange={(e) => setNo(e.target.value.toUpperCase())} maxLength={20} placeholder="e.g. EMP-001" className={inputCls} />
      </div>
      <button type="submit" disabled={pending || no.trim() === saved} className={btn('primary', 'sm')}>
        Save No.
      </button>
    </form>
  );
}

/** Staff-level setting (not per month): fixed share of a job's labour charge. Locked % on invoices when set. */
function LaborPctPanel({ row }: { row: PayrollRow }) {
  const { pending, run } = useAction();
  const [pct, setPct] = useState(row.laborPct === null ? '' : String(row.laborPct));
  const saved = row.laborPct === null ? '' : String(row.laborPct);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => setStaffLaborPct(row.staffId, pct === '' ? null : pct));
      }}
      className="no-print flex flex-wrap items-end gap-2 rounded-lg border border-emerald-100 bg-emerald-50/40 p-4"
    >
      <div className="min-w-40 flex-1">
        <label className={labelCls}>
          Fixed Labour %{' '}
          <InfoTip>{pct === '' ? 'Empty: the % is typed on each invoice.' : `On invoices this mechanic always gets ${pct}% of the labour charge (locked).`}</InfoTip>
        </label>
        <div className="relative">
          <input
            type="number"
            min={0}
            max={100}
            step="0.01"
            value={pct}
            onChange={(e) => setPct(e.target.value)}
            placeholder="Not fixed"
            className={`${inputCls} pr-7`}
          />
          <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-slate-400">%</span>
        </div>
      </div>
      <button type="submit" disabled={pending || pct === saved} className={btn('success', 'sm')}>
        Save %
      </button>
    </form>
  );
}

/**
 * Date-wise salary advances for this staff member and month: list + add (locked once the salary is paid).
 * Paid from the Cash Ledger (cash in hand goes down) or a bank (a Bank Ledger withdrawal); deducted from the salary either way.
 */
function AdvancesPanel({ row, month, advances }: { row: PayrollRow; month: string; advances: SalaryAdvance[] }) {
  const { pending, run } = useAction();
  const banks = usePaymentBanks();
  const [method, setMethod] = useState<SalaryPayMethod>('Cash');
  const [bankId, setBankId] = useState(0);
  const bank = bankId || (banks.length === 1 ? banks[0].id : 0);
  const today = isoDate();
  const first = `${month}-01`;
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const [date, setDate] = useState(today.startsWith(month) ? today : first);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const small = `${inputCls} py-1.5 text-xs`;

  return (
    <div className="no-print space-y-2 rounded-lg border border-rose-100 bg-rose-50/30 p-4">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold tracking-wider text-rose-700 uppercase">Salary Advances — {monthLabel(month)}</h4>
        <span className="text-xs font-bold text-rose-700">Total: {formatLKR(row.advances)}</span>
      </div>
      {advances.length === 0 && row.typedAdvance === 0 && <p className="text-xs text-slate-400">No advances this month.</p>}
      {(advances.length > 0 || row.typedAdvance > 0) && (
        <div className="divide-y divide-rose-100 rounded-lg border border-rose-100 bg-white text-xs">
          {row.typedAdvance > 0 && (
            <div className="flex items-center justify-between px-3 py-1.5 text-slate-500">
              <span>Earlier entry (typed on the payslip)</span>
              <span className="font-semibold">{formatLKR(row.typedAdvance)}</span>
            </div>
          )}
          {advances.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
              <span className="text-slate-700">
                <strong>{a.date}</strong>
                <span
                  className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${a.method === 'Bank' ? 'bg-blue-50 text-blue-700' : 'bg-amber-50 text-amber-700'}`}
                  title={a.method === 'Bank' ? 'Paid from a bank — a Bank Ledger withdrawal' : 'Paid in cash — Cash Ledger'}
                >
                  {a.method === 'Bank' ? (a.bankName ?? 'Bank') : 'Cash'}
                </span>
                {a.note && <span className="text-slate-500"> — {a.note}</span>}
              </span>
              <span className="flex items-center gap-2">
                <span className="font-semibold text-rose-700">{formatLKR(a.amount)}</span>
                {!row.isPaid && (
                  <button
                    type="button"
                    title="Delete advance"
                    disabled={pending}
                    onClick={() =>
                      confirm(
                        `Delete the ${formatLKR(a.amount)} advance on ${a.date}?${a.method === 'Bank' && a.bankName ? `\n\nIts withdrawal from ${a.bankName} is taken off the Bank Ledger too.` : '\n\nThe cash comes back in the Cash Ledger.'}`,
                      ) && run(() => deleteSalaryAdvance(a.id))
                    }
                    className="text-rose-400 hover:text-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
      {!row.isPaid && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => addSalaryAdvance(row.staffId, date, amount, note, { method, bankId: method === 'Bank' ? bank : null }),
              () => {
                setAmount('');
                setNote('');
              },
            );
          }}
          className="grid grid-cols-1 gap-2 sm:grid-cols-[140px_120px_1fr_auto]"
        >
          <input type="date" required min={first} max={last} value={date} onChange={(e) => setDate(e.target.value)} className={small} />
          <input type="number" required min={1} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (LKR)" className={small} />
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} placeholder="Note (optional)" className={small} />
          <button type="submit" disabled={pending || !amount || (method === 'Bank' && !bank)} className={btn('danger', 'sm')}>
            <Plus className="h-3.5 w-3.5" /> Add Advance
          </button>
          {/* Payment source: the ledger the advance is paid out of */}
          <div className="flex flex-wrap items-center gap-2 sm:col-span-4">
            <span className="text-xs font-semibold text-rose-800">Paid from</span>
            {(['Cash', 'Bank'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={`rounded-lg border px-3 py-1 text-xs font-semibold ${method === m ? 'border-rose-400 bg-white text-rose-800 ring-2 ring-rose-400/20' : 'border-rose-100 bg-rose-50 text-rose-700 hover:bg-white'}`}
              >
                {m === 'Cash' ? 'Cash Ledger' : 'Bank Ledger'}
              </button>
            ))}
            {method === 'Bank' &&
              (banks.length ? (
                <select value={bank} onChange={(e) => setBankId(Number(e.target.value))} className={`${inputCls} w-auto py-1 text-xs`}>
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
            <span className="text-[11px] text-slate-500">
              {method === 'Cash'
                ? 'Shown in the Cash Ledger as a Salary Advance — cash in hand goes down.'
                : 'A Bank Ledger withdrawal (category Salary Advance) — cash in hand is not changed.'}{' '}
              Deducted from the {monthLabel(month)} salary.
            </span>
          </div>
        </form>
      )}
    </div>
  );
}

const OTHER = '__other__';

/** The salary box for each pay basis: its label, starting amount and what the amount means. */
const SALARY_FIELD: Record<PayBasis, { label: string; start: string; hint: string }> = {
  Monthly: { label: 'Base Monthly Salary (LKR) *', start: '50000', hint: 'Paid in full each month.' },
  Daily: { label: 'Daily Salary (LKR per day) *', start: '2000', hint: 'Paid for each day worked — × the working days on the payslip (from Attendance, Half Day = ½).' },
};

function AddStaffForm({ onClose }: { onClose: () => void }) {
  const { pending, run } = useAction();
  const [designation, setDesignation] = useState<string>('Mechanic');
  const isOther = designation === OTHER;
  const [basis, setBasis] = useState<PayBasis>('Monthly');
  const [salary, setSalary] = useState(SALARY_FIELD.Monthly.start);
  const field = SALARY_FIELD[basis];
  const amount = Number(salary) || 0;
  const changeBasis = (next: PayBasis) => {
    // An amount still at the starting figure follows the basis; a typed amount is kept for the user to adjust.
    if (salary === SALARY_FIELD[basis].start || !salary) setSalary(SALARY_FIELD[next].start);
    setBasis(next);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = formToObject(e.currentTarget);
        const role = isOther ? f.customRole : designation;
        run(
          () =>
            addStaff({
              employeeNo: f.employeeNo,
              name: f.name,
              role,
              phone: f.phone,
              baseSalary: salary,
              payBasis: basis,
              overtimeRate: f.overtimeRate,
              laborPct: f.laborPct,
            }),
          onClose,
        );
      }}
      className="space-y-4 p-6"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Employee No.</label>
          <input name="employeeNo" maxLength={20} placeholder="e.g. EMP-001" className={`${inputCls} uppercase`} />
        </div>
        <div>
          <label className={labelCls}>Full Name *</label>
          <input required name="name" placeholder="e.g. Nimal Shantha" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Designation *</label>
          <select required value={designation} onChange={(e) => setDesignation(e.target.value)} className={inputCls}>
            {STAFF_DESIGNATIONS.map((group) => (
              <optgroup key={group.group} label={group.group}>
                {group.options.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value={OTHER}>Other (type below)…</option>
          </select>
          {isOther && <input required autoFocus name="customRole" maxLength={60} placeholder="Enter designation" className={`${inputCls} mt-2`} />}
        </div>
        <div>
          <label className={labelCls}>Phone</label>
          <input name="phone" placeholder="e.g. 077 000 0000" className={inputCls} />
        </div>
        <div className="sm:col-span-2">
          <span className={labelCls}>Pay Basis *</span>
          <div role="radiogroup" aria-label="Pay basis" className="grid grid-cols-2 gap-2">
            {PAY_BASES.map((b) => (
              <button
                key={b}
                type="button"
                role="radio"
                aria-checked={basis === b}
                onClick={() => changeBasis(b)}
                className={`rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                  basis === b ? 'border-blue-500 bg-blue-50 text-blue-800 ring-1 ring-blue-500' : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="block font-semibold">{b === 'Monthly' ? 'Monthly Salary' : 'Daily Salary'}</span>
                <span className="block text-[11px] text-slate-500">{b === 'Monthly' ? 'Fixed amount per month' : 'Rate per day worked'}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <label htmlFor="staff-salary" className={labelCls}>
            {field.label}
          </label>
          <input
            id="staff-salary"
            required
            type="number"
            min={0}
            step="0.01"
            value={salary}
            onChange={(e) => setSalary(e.target.value)}
            placeholder={basis === 'Daily' ? 'e.g. 2000' : 'e.g. 50000'}
            className={inputCls}
          />
          <p className="mt-1 text-[11px] text-slate-500">
            {field.hint}
            {basis === 'Daily' && amount > 0 && <> About {formatLKR(amount * 26)} for a 26-day month.</>}
          </p>
        </div>
        <div>
          <label className={labelCls}>Overtime Hourly Rate (LKR)</label>
          <input type="number" min={0} name="overtimeRate" defaultValue={350} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Fixed Labour % (optional)</label>
          <input type="number" min={0} max={100} step="0.01" name="laborPct" placeholder="Not fixed — typed on each invoice" className={inputCls} />
        </div>
      </div>
      <ModalFooter onCancel={onClose} submitLabel="Save Staff Member" pending={pending} />
    </form>
  );
}
