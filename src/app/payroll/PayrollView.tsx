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
import { GARAGE } from '@/lib/config';
import { formatDateTime, formatLKR, isoDate, monthLabel } from '@/lib/format';
import { calcNetSalary } from '@/lib/payroll';
import { STAFF_DESIGNATIONS, type PayrollRow, type SalaryAdvance } from '@/lib/types';

export function PayrollView({ month, rows, advances }: { month: string; rows: PayrollRow[]; advances: SalaryAdvance[] }) {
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
                <th className="px-4 py-3">Labour Earned</th>
                <th className="px-4 py-3">Job Bonus</th>
                <th className="px-4 py-3">Advances</th>
                <th className="px-4 py-3">Net Payable</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {rows.length === 0 && <EmptyRow colSpan={10}>No staff members yet.</EmptyRow>}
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
                    <td className="px-4 py-3.5 whitespace-nowrap text-slate-700">{formatLKR(s.baseSalary)}</td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap text-slate-600">
                      {formatLKR(otPay)} <span className="text-slate-400">({s.overtimeHours}h)</span>
                    </td>
                    <td className="px-4 py-3.5 font-medium whitespace-nowrap text-emerald-700" title="Labour charges credited on invoices issued this month">
                      + {formatLKR(s.laborEarnings)}
                    </td>
                    <td className="px-4 py-3.5 font-medium whitespace-nowrap text-emerald-700">+ {formatLKR(s.commissionBonus)}</td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-rose-600">- {formatLKR(s.advances)}</td>
                    <td className="px-4 py-3.5 font-bold whitespace-nowrap text-slate-900">{formatLKR(net)}</td>
                    <td className="px-4 py-3.5">
                      <Badge cls={s.isPaid ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-800'}>
                        {s.isPaid ? 'Salary Paid' : 'Pending'}
                      </Badge>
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
        {slip && <Payslip row={slip} month={month} advances={advances.filter((a) => a.staffId === slip.staffId)} onClose={() => setSlipId(null)} />}
      </Modal>
    </>
  );
}

function Payslip({ row, month, advances, onClose }: { row: PayrollRow; month: string; advances: SalaryAdvance[]; onClose: () => void }) {
  const { pending, run } = useAction();
  const { otPay, gross, net } = calcNetSalary(row);
  return (
    <div className="space-y-4 p-6">
      {!row.isPaid && (
        <form
          key={`${row.staffId}-${month}`}
          onSubmit={(e) => {
            e.preventDefault();
            const f = formToObject(e.currentTarget);
            run(() => savePayroll(row.staffId, month, { workingDays: f.workingDays, overtimeHours: f.overtimeHours, commissionBonus: f.commissionBonus }));
          }}
          className="no-print space-y-3 rounded-lg border border-slate-200 p-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Working Days</label>
              <input type="number" min={0} max={31} name="workingDays" defaultValue={row.workingDays} className={inputCls} />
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
          <ModalFooter onCancel={onClose} submitLabel="Update Calculations" pending={pending} />
        </form>
      )}

      {!row.isPaid && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
          <p className="text-xs text-emerald-900">
            Net pay for {monthLabel(month)}: <strong>{formatLKR(net)}</strong> — mark it paid once the salary is handed over.
          </p>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              confirm(`Mark ${row.name}'s ${monthLabel(month)} salary of ${formatLKR(net)} as paid? It will be locked.`) &&
              run(() => markSalaryPaid(row.staffId, month))
            }
            className={btn('success', 'sm')}
          >
            Mark Salary as Paid
          </button>
        </div>
      )}
      <EmployeeNoPanel key={`emp-${row.staffId}`} row={row} />
      <LaborPctPanel key={`pct-${row.staffId}`} row={row} />
      <AdvancesPanel row={row} month={month} advances={advances} />
      <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-100 bg-rose-50/30 p-3">
        <p className="text-xs text-slate-600">
          Left the workshop? Mark as resigned to remove {row.name} from payroll and mechanic lists.{' '}
          {row.employeeNo ? `Employee No. ${row.employeeNo} stays with them and is never reused.` : ''}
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
            <h4 className="font-bold text-slate-900">{GARAGE.shortName} — Employee Payslip</h4>
            <p className="text-xs text-slate-500">
              {row.employeeNo ? `${row.employeeNo} • ` : ''}
              {row.name} • {row.role} • Period: {monthLabel(month)}
            </p>
            {row.isPaid && <p className="text-xs text-emerald-700">Paid on {formatDateTime(row.paidAt)}</p>}
          </div>
          <span className="text-sm font-bold text-emerald-700">Net Pay: {formatLKR(net)}</span>
        </div>
        <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
          <TotalRow label={`Basic Monthly Salary (${row.workingDays} working days):`} value={formatLKR(row.baseSalary)} className="" />
          <TotalRow label={`Overtime (${row.overtimeHours} hrs @ ${formatLKR(row.overtimeRate)}/hr):`} value={formatLKR(otPay)} className="" />
          <TotalRow label="Labour Earned (invoiced jobs this month):" value={`+ ${formatLKR(row.laborEarnings)}`} className="text-emerald-700" />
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
        <label className={labelCls}>Employee No.</label>
        <input value={no} onChange={(e) => setNo(e.target.value.toUpperCase())} maxLength={20} placeholder="e.g. EMP-001" className={inputCls} />
        <p className="mt-1 text-[11px] text-slate-500">Each number is used once - a changed or resigned employee's number is never given out again.</p>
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
        <label className={labelCls}>Fixed Labour %</label>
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
        <p className="mt-1 text-[11px] text-slate-500">
          {pct === '' ? 'Empty: the % is typed on each invoice.' : `On invoices this mechanic always gets ${pct}% of the labour charge (locked).`}
        </p>
      </div>
      <button type="submit" disabled={pending || pct === saved} className={btn('success', 'sm')}>
        Save %
      </button>
    </form>
  );
}

/** Date-wise salary advances for this staff member and month: list + add (locked once the salary is paid). */
function AdvancesPanel({ row, month, advances }: { row: PayrollRow; month: string; advances: SalaryAdvance[] }) {
  const { pending, run } = useAction();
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
                {a.note && <span className="text-slate-500"> — {a.note}</span>}
              </span>
              <span className="flex items-center gap-2">
                <span className="font-semibold text-rose-700">{formatLKR(a.amount)}</span>
                {!row.isPaid && (
                  <button
                    type="button"
                    title="Delete advance"
                    disabled={pending}
                    onClick={() => confirm(`Delete the ${formatLKR(a.amount)} advance on ${a.date}?`) && run(() => deleteSalaryAdvance(a.id))}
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
              () => addSalaryAdvance(row.staffId, date, amount, note),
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
          <button type="submit" disabled={pending || !amount} className={btn('danger', 'sm')}>
            <Plus className="h-3.5 w-3.5" /> Add Advance
          </button>
        </form>
      )}
    </div>
  );
}

const OTHER = '__other__';

function AddStaffForm({ onClose }: { onClose: () => void }) {
  const { pending, run } = useAction();
  const [designation, setDesignation] = useState<string>('Mechanic');
  const isOther = designation === OTHER;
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
              baseSalary: f.baseSalary,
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
        <div>
          <label className={labelCls}>Base Monthly Salary (LKR) *</label>
          <input required type="number" min={0} name="baseSalary" defaultValue={50000} className={inputCls} />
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
