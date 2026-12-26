'use client';

import { useEffect, useState } from 'react';
import { addSalaryAdvance, listAdvanceStaff } from '@/actions/payroll';
import { ModalFooter, inputCls, labelCls, useAction } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { formatLKR, isoDate, monthLabel } from '@/lib/format';
import type { AdvanceStaffOption } from '@/lib/types';

/**
 * Pay a salary advance straight from the Cash Ledger or the Bank Ledger: pick the employee and enter the amount.
 * Saved as a salary advance on the employee's payroll for the month of the payment date (taken off that salary) — Cash Ledger → cash out,
 * Bank Ledger → a withdrawal from the chosen bank, category "Salary Advance".
 */
export function SalaryAdvancePaymentForm({
  bankId,
  onDone,
  onCancel,
}: {
  /** Bank Ledger: the bank chosen at the top of the entry form. Left out (Cash Ledger): paid in cash. */
  bankId?: number;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { pending, run } = useAction();
  const [staff, setStaff] = useState<AdvanceStaffOption[] | null>(null);
  const [staffId, setStaffId] = useState(0);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(isoDate());
  const [note, setNote] = useState('');
  // The payroll month is the month of the payment date.
  const month = date.slice(0, 7);

  useEffect(() => {
    let alive = true;
    setStaff(null);
    listAdvanceStaff(month)
      .then((r) => alive && setStaff(r))
      .catch(() => alive && setStaff([]));
    return () => {
      alive = false;
    };
  }, [month]);

  const employee = staff?.find((s) => s.id === staffId);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addSalaryAdvance(staffId, date, amount, note, bankId ? { method: 'Bank', bankId } : { method: 'Cash' }), onDone);
      }}
      className="space-y-3"
    >
      <div>
        <label className={labelCls}>Employee *</label>
        {staff === null ? (
          <p className="text-xs text-slate-500">Loading employees…</p>
        ) : staff.length ? (
          <select required value={staffId} onChange={(e) => setStaffId(Number(e.target.value))} className={inputCls}>
            <option value={0}>— Select employee —</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id} disabled={s.salaryPaid}>
                {s.name}
                {s.employeeNo ? ` (${s.employeeNo})` : ''}
                {s.salaryPaid ? ' — salary paid' : ''}
              </option>
            ))}
          </select>
        ) : (
          <p className="text-xs text-slate-500">No active employees.</p>
        )}
        {employee && (
          <p className="mt-1 text-[11px] text-slate-500">
            {monthLabel(month)}: advances so far <strong>{formatLKR(employee.advanced)}</strong>
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>
            Date * <InfoTip>Deducted from the {monthLabel(month)} salary.</InfoTip>
          </label>
          <input
            type="date"
            required
            max={isoDate()}
            value={date}
            onChange={(e) => {
              const d = e.target.value;
              if (!d) return;
              setDate(d);
              // Another month → another payslip: pick the employee again.
              if (d.slice(0, 7) !== month) setStaffId(0);
            }}
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>Advance Amount (LKR) *</label>
          <input
            type="number"
            required
            min={1}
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
          Note <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} className={inputCls} />
      </div>

      <ModalFooter onCancel={onCancel} submitLabel="Pay Advance" variant="danger" pending={pending} disabled={!employee || employee.salaryPaid || !Number(amount)} />
    </form>
  );
}
