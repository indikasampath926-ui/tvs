'use client';

import { useEffect, useState } from 'react';
import { listAllowanceDues, recordAllowancePayment } from '@/actions/allowances';
import { ModalFooter, inputCls, labelCls, useAction } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { formatLKR, isoDate, monthLabel } from '@/lib/format';
import type { AllowanceDueEmployee, SalaryPayMethod } from '@/lib/types';

/**
 * Pay a staff allowance from the Cash Ledger or the Bank Ledger: pick the employee and the allowance.
 * Saved as an allowance payment linked to the employee's payroll for the month of the payment date — Cash Ledger → a cash line, Bank Ledger → a
 * withdrawal from the chosen bank (both category "Allowances") — and deducted from that month's salary, so it is never paid twice.
 */
export function AllowancePaymentForm({
  bankId,
  onDone,
  onCancel,
}: {
  /** Bank Ledger: the bank chosen at the top of the entry form — paid by Bank from it. Left out (Cash Ledger): paid in Cash. */
  bankId?: number;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { pending, run } = useAction();
  const method: SalaryPayMethod = bankId ? 'Bank' : 'Cash';
  const [dues, setDues] = useState<AllowanceDueEmployee[] | null>(null);
  // Admin: any amount (above what is due, or before any days are worked); others: up to what is due.
  const [customAmount, setCustomAmount] = useState(false);
  const [staffId, setStaffId] = useState(0);
  const [allowanceId, setAllowanceId] = useState(0);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(isoDate());
  // The payroll month is the month of the payment date.
  const month = date.slice(0, 7);
  const [note, setNote] = useState('');

  // Employees and what is still due, for the chosen payroll month.
  useEffect(() => {
    let alive = true;
    setDues(null);
    listAllowanceDues(month)
      .then((r) => {
        if (!alive) return;
        setDues(r.employees);
        setCustomAmount(r.customAmount);
      })
      .catch(() => alive && setDues([]));
    return () => {
      alive = false;
    };
  }, [month]);

  const employee = dues?.find((e) => e.staffId === staffId);
  const allowance = employee?.allowances.find((a) => a.allowanceId === allowanceId);

  const pickEmployee = (sid: number) => {
    setStaffId(sid);
    // One allowance due → pick it at once.
    const only = dues?.find((e) => e.staffId === sid)?.allowances;
    const a = only?.length === 1 ? only[0] : undefined;
    setAllowanceId(a?.allowanceId ?? 0);
    setAmount(a?.due ? String(a.due) : '');
  };
  const pickAllowance = (aid: number) => {
    setAllowanceId(aid);
    const a = employee?.allowances.find((x) => x.allowanceId === aid);
    setAmount(a?.due ? String(a.due) : '');
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            recordAllowancePayment({
              staffId,
              allowanceId,
              month,
              date,
              amount,
              method,
              bankId: bankId || null,
              note,
            }),
          onDone,
        );
      }}
      className="space-y-3"
    >
      <div>
        <label className={labelCls}>Employee *</label>
        {dues === null ? (
          <p className="text-xs text-slate-500">Loading employees…</p>
        ) : dues.length ? (
          <select required value={staffId} onChange={(e) => pickEmployee(Number(e.target.value))} className={inputCls}>
            <option value={0}>— Select employee —</option>
            {dues.map((e) => (
              <option key={e.staffId} value={e.staffId}>
                {e.name}
                {e.employeeNo ? ` (${e.employeeNo})` : ''}
              </option>
            ))}
          </select>
        ) : (
          <p className="text-xs text-slate-500">
            No allowances due for {monthLabel(month)}. An employee is listed once an allowance is assigned to them and that month&apos;s salary is not paid yet
            —{' '}
            <a href={`/payroll/allowances?month=${month}`} className="text-blue-600 hover:underline">
              Staff &amp; Payroll → Allowances
            </a>
            .
          </p>
        )}
      </div>

      {employee && (
        <div>
          <label className={labelCls}>Allowance Type *</label>
          <select required value={allowanceId} onChange={(e) => pickAllowance(Number(e.target.value))} className={inputCls}>
            <option value={0}>— Select allowance —</option>
            {employee.allowances.map((a) => (
              <option key={a.allowanceId} value={a.allowanceId}>
                {a.name} — {a.manual ? 'manual (enter amount)' : `due ${formatLKR(a.due)}`}
              </option>
            ))}
          </select>
          {allowance?.manual && (
            <p className="mt-1 text-[11px] text-slate-500">
              Manual / Discretionary — type the amount being paid{allowance.paid > 0 && <> (already paid {formatLKR(allowance.paid)})</>}; it is added to the{' '}
              {monthLabel(month)} payslip.
            </p>
          )}
          {allowance && !allowance.manual && (
            <p className="mt-1 text-[11px] text-slate-500">
              {monthLabel(month)}: {formatLKR(allowance.amount)}
              {allowance.days !== null && (
                <>
                  {' '}
                  ({allowance.days} working day{allowance.days === 1 ? '' : 's'} so far)
                </>
              )}
              {allowance.paid > 0 && <> • already paid {formatLKR(allowance.paid)}</>} • still due <strong>{formatLKR(allowance.due)}</strong>
            </p>
          )}
        </div>
      )}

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
              // Another month → another payslip: pick the employee and allowance again.
              if (d.slice(0, 7) !== month) {
                setStaffId(0);
                setAllowanceId(0);
                setAmount('');
              }
            }}
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>Amount (LKR) *</label>
          <input
            type="number"
            required
            min={0.01}
            max={customAmount || allowance?.manual ? undefined : allowance?.due}
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            className={inputCls}
          />
          {customAmount && allowance && !allowance.manual && Number(amount) > allowance.due && (
            <p className="mt-1 text-[11px] text-amber-700">
              Custom amount — {formatLKR(Number(amount) - allowance.due)} above what is due; the allowance on the payslip goes up to match.
            </p>
          )}
        </div>
      </div>
      <div>
        <label className={labelCls}>
          Note <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={150} className={inputCls} />
      </div>

      <ModalFooter
        onCancel={onCancel}
        submitLabel="Pay Allowance"
        variant="success"
        pending={pending}
        disabled={!allowance || !Number(amount)}
      />
    </form>
  );
}
