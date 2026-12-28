'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Banknote, Check, Pause, Pencil, Play, Plus, Trash2, Users, X } from 'lucide-react';
import {
  addAllowanceType,
  deleteAllowancePayment,
  deleteAllowanceType,
  recordAllowancePayment,
  setAllowanceActive,
  setAllowanceAssignments,
  updateAllowanceType,
} from '@/actions/allowances';
import { useCan, useSessionUser } from '@/components/Permissions';
import { usePaymentBanks } from '@/components/usePaymentBanks';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { formatLKR, isoDate, monthLabel } from '@/lib/format';
import type { AllowanceCalc, AllowanceType, AllowancesPageData, PayrollAllowance, SalaryPayMethod } from '@/lib/types';

type Draft = { name: string; calc: AllowanceCalc; defaultRate: string };
const empty: Draft = { name: '', calc: 'amount', defaultRate: '' };
const rateText = (a: { calc: AllowanceCalc; defaultRate: number }) =>
  a.calc === 'manual'
    ? 'Manual / Discretionary — amount entered when paid'
    : a.calc === 'pct'
    ? `${a.defaultRate}% of basic salary`
    : a.calc === 'daily'
      ? `${formatLKR(a.defaultRate)} / working day`
      : `${formatLKR(a.defaultRate)} / month`;
const daysText = (days: number) => `${days} working day${days === 1 ? '' : 's'}`;

/** Type (Rs. / %) and default rate — shared by the add row and the edit row. */
function DraftFields({ d, set }: { d: Draft; set: (d: Draft) => void }) {
  return (
    <>
      <select value={d.calc} onChange={(e) => set({ ...d, calc: e.target.value as AllowanceCalc })} className={`${inputCls} py-1.5 sm:w-52`}>
        <option value="amount">Fixed amount (Rs. / month)</option>
        <option value="pct">% of basic salary</option>
        <option value="daily">Per working day (Rs. / day, from Attendance)</option>
        <option value="manual">Manual / Discretionary (amount entered when paid)</option>
      </select>
      {d.calc === 'manual' ? (
        <p className="text-xs text-slate-500 sm:w-40">No rate — type the amount each time it is paid.</p>
      ) : (
      <div className="relative sm:w-40">
        <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-slate-400">{d.calc === 'pct' ? '%' : 'Rs.'}</span>
        <input
          type="number"
          min={0}
          max={d.calc === 'pct' ? 100 : undefined}
          step="0.01"
          value={d.defaultRate}
          onChange={(e) => set({ ...d, defaultRate: e.target.value })}
          placeholder="Default rate"
          className={`${inputCls} py-1.5 pl-9 text-right`}
        />
      </div>
      )}
    </>
  );
}

type PayTarget = { staffId: number; staffName: string; allowance: PayrollAllowance };

/**
 * Staff & Payroll → Allowances:
 *  1. allowance types (food, fuel …) with a default rate;
 *  2. which employees get each one (optionally at their own rate);
 *  3. a month's allowances per employee — paid on their own (Cash → Cash Ledger, Bank → Bank Ledger, category "Allowances")
 *     or left to be paid with the salary. Whatever is paid here is deducted from that month's salary.
 */
export function AllowancesView({ data }: { data: AllowancesPageData }) {
  const router = useRouter();
  const can = useCan();
  const canEdit = can('payroll', 'edit');
  const canPay = can('payroll', 'add');
  const canDelete = can('payroll', 'delete');
  // Admin: may pay a custom amount — above what is due, or before any days are worked.
  const customAmount = useSessionUser()?.role === 'Admin';
  const { month, types, staff, assignments, rows, payments } = data;
  const [draft, setDraft] = useState<Draft>(empty);
  const [editId, setEditId] = useState<number | null>(null);
  const [edit, setEdit] = useState<Draft>(empty);
  const [assignFor, setAssignFor] = useState<AllowanceType | null>(null);
  const [payFor, setPayFor] = useState<PayTarget | null>(null);
  const { pending, run } = useAction();

  const staffName = useMemo(() => new Map(staff.map((s) => [s.id, s.name])), [staff]);
  const monthRows = rows.filter((r) => r.allowances.length > 0);
  const totals = monthRows.reduce(
    (t, r) => {
      for (const a of r.allowances) {
        t.amount += a.amount;
        t.paid += a.paid;
      }
      return t;
    },
    { amount: 0, paid: 0 },
  );

  const saveEdit = () =>
    editId !== null &&
    edit.name.trim() &&
    run(
      () => updateAllowanceType(editId, edit),
      () => setEditId(null),
    );

  return (
    <>
      <div className={`${cardCls} space-y-1 p-4`}>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          Allowances
          <InfoTip width="max-w-sm">
          Add allowance types (e.g. Food, Fuel, Transport) with a default rate — a fixed amount, or a % of basic salary — and assign each one to the employees
          who get it. A <strong>Manual / Discretionary</strong> type has no rate: nothing builds up, and you type the amount (any amount) each time you pay it. Assigned allowances are added to their monthly payslip. An allowance can also be paid on its own below: Cash goes to the Cash Ledger and
          Bank to the Bank Ledger, both under the <strong>Allowances</strong> category, and it is deducted from that month&apos;s salary so it is never paid
          twice.
          </InfoTip>
        </h2>
      </div>

      {canEdit && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.name.trim())
              run(
                () => addAllowanceType(draft),
                () => setDraft(empty),
              );
          }}
          className={`${cardCls} flex flex-col gap-3 p-4 lg:flex-row lg:items-center`}
        >
          <input
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            maxLength={60}
            placeholder="New allowance, e.g. Food, Fuel, Transport"
            className={`${inputCls} lg:max-w-xs`}
          />
          <DraftFields d={draft} set={setDraft} />
          <button type="submit" disabled={pending || !draft.name.trim()} className={`${btn('primary')} shrink-0 lg:ml-auto`}>
            <Plus className="h-4 w-4" /> Add Allowance
          </button>
        </form>
      )}

      {/* 1. Allowance types */}
      <div className={`${cardCls} overflow-hidden`}>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className={theadRowCls}>
              <th className="px-4 py-3">Allowance ({types.length})</th>
              <th className="px-4 py-3">Default Rate</th>
              <th className="px-4 py-3">Employees</th>
              <th className="px-4 py-3">Status</th>
              {canEdit && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {types.length === 0 && <EmptyRow colSpan={canEdit ? 5 : 4}>No allowances yet{canEdit ? ' — add one above.' : '.'}</EmptyRow>}
            {types.map((a) =>
              editId === a.id ? (
                <tr key={a.id} className="bg-blue-50/40">
                  <td className="px-4 py-2">
                    <input
                      autoFocus
                      value={edit.name}
                      maxLength={60}
                      onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveEdit();
                        if (e.key === 'Escape') setEditId(null);
                      }}
                      className={`${inputCls} py-1.5`}
                    />
                  </td>
                  <td colSpan={3} className="px-4 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <DraftFields d={edit} set={setEdit} />
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex justify-end gap-1">
                      <button type="button" title="Save" disabled={pending} onClick={saveEdit} className={btn('primary', 'sm')}>
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" title="Cancel" onClick={() => setEditId(null)} className={btn('secondary', 'sm')}>
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                <tr key={a.id} className={`hover:bg-slate-50/70 ${a.isActive ? '' : 'text-slate-400'}`}>
                  <td className={`px-4 py-2.5 font-medium ${a.isActive ? 'text-slate-800' : ''}`}>{a.name}</td>
                  <td className="px-4 py-2.5 text-xs">{rateText(a)}</td>
                  <td className="px-4 py-2.5 text-xs">
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => setAssignFor(a)}
                        className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                      >
                        <Users className="h-3.5 w-3.5" />
                        {a.assigned ? `${a.assigned} employee${a.assigned === 1 ? '' : 's'}` : 'Assign employees'}
                      </button>
                    ) : a.assigned ? (
                      `${a.assigned} employee${a.assigned === 1 ? '' : 's'}`
                    ) : (
                      <span className="text-slate-400">Not assigned</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge cls={a.isActive ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-500'}>
                      {a.isActive ? 'In use' : 'Stopped'}
                    </Badge>
                  </td>
                  {canEdit && (
                    <td className="px-4 py-2.5">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          title="Edit"
                          onClick={() => {
                            setEditId(a.id);
                            setEdit({ name: a.name, calc: a.calc, defaultRate: String(a.defaultRate) });
                          }}
                          className={btn('secondary', 'sm')}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title={a.isActive ? 'Stop — no longer added to unpaid payslips' : 'Resume'}
                          disabled={pending}
                          onClick={() => run(() => setAllowanceActive(a.id, !a.isActive))}
                          className={btn('secondary', 'sm')}
                        >
                          {a.isActive ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          title="Delete (only if it was never paid — otherwise stop it)"
                          disabled={pending}
                          onClick={() => confirm(`Delete allowance "${a.name}"?`) && run(() => deleteAllowanceType(a.id))}
                          className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 disabled:opacity-30"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>

      {/* 2. This month's allowances per employee */}
      <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3 p-4`}>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Allowances for {monthLabel(month)}</h2>
          <p className="text-xs text-slate-500">
            Total {formatLKR(totals.amount)} • Paid separately <strong className="text-emerald-700">{formatLKR(totals.paid)}</strong> • Left for the salary{' '}
            <strong className="text-amber-700">{formatLKR(Math.max(0, totals.amount - totals.paid))}</strong>
          </p>
        </div>
        <input
          type="month"
          value={month}
          onChange={(e) => e.target.value && router.push(`/payroll/allowances?month=${e.target.value}`)}
          className={`${inputCls} w-auto py-1.5 text-xs`}
        />
      </div>
      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Allowance</th>
                <th className="px-4 py-3 text-right">This Month</th>
                <th className="px-4 py-3 text-right">Paid Separately</th>
                <th className="px-4 py-3 text-right">Still Due</th>
                <th className="px-4 py-3 text-right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {monthRows.length === 0 && <EmptyRow colSpan={6}>No allowances for {monthLabel(month)} — assign allowance types to employees above.</EmptyRow>}
              {monthRows.flatMap((r) =>
                r.allowances.map((a, i) => {
                  const due = Math.max(0, Math.round((a.amount - a.paid) * 100) / 100);
                  return (
                    <tr key={`${r.staffId}-${a.allowanceId}`} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-medium text-slate-800">
                        {i === 0 && (
                          <>
                            {staffName.get(r.staffId)}
                            {r.salaryPaid && <div className="text-[11px] font-normal text-emerald-700">salary paid — locked</div>}
                          </>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">{a.name}</td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {formatLKR(a.amount)}
                        {a.days !== null && <div className="text-[11px] text-slate-500">{daysText(a.days)}</div>}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap text-emerald-700">{a.paid ? formatLKR(a.paid) : '—'}</td>
                      <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap text-slate-900">
                        {r.salaryPaid ? (
                          <span className="text-xs font-normal text-slate-400">with salary</span>
                        ) : a.manual ? (
                          <span className="text-xs font-normal text-slate-400">manual</span>
                        ) : (
                          formatLKR(due)
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {canPay && !r.salaryPaid && (due > 0 || customAmount || a.manual) && (
                          <button
                            type="button"
                            onClick={() => setPayFor({ staffId: r.staffId, staffName: staffName.get(r.staffId) ?? '', allowance: a })}
                            className={btn('success', 'sm')}
                          >
                            <Banknote className="h-3.5 w-3.5" /> Pay
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Payments made this month */}
      <div className={`${cardCls} overflow-hidden`}>
        <div className="border-b border-slate-100 px-4 py-3">
          <h3 className="text-sm font-semibold text-slate-900">Allowance payments — {monthLabel(month)}</h3>
        </div>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className={theadRowCls}>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Allowance</th>
              <th className="px-4 py-3">Paid By</th>
              <th className="px-4 py-3 text-right">Amount</th>
              {canDelete && <th className="px-4 py-3" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {payments.length === 0 && <EmptyRow colSpan={canDelete ? 6 : 5}>No allowances paid separately for {monthLabel(month)}.</EmptyRow>}
            {payments.map((p) => {
              const locked = rows.find((r) => r.staffId === p.staffId)?.salaryPaid;
              return (
                <tr key={p.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">{p.date}</td>
                  <td className="px-4 py-2.5 font-medium text-slate-800">{p.staffName}</td>
                  <td className="px-4 py-2.5 text-slate-700">
                    {p.allowanceName}
                    {p.note && <div className="text-[11px] text-slate-500">{p.note}</div>}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{p.method === 'Bank' ? `Bank Ledger — ${p.bankName ?? 'bank'}` : 'Cash Ledger'}</td>
                  <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap">{formatLKR(p.amount)}</td>
                  {canDelete && (
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        title={locked ? 'The salary for this month is paid — locked' : 'Delete (also removes the ledger entry)'}
                        disabled={pending || locked}
                        onClick={() =>
                          confirm(
                            `Delete this ${p.allowanceName} allowance payment of ${formatLKR(p.amount)} to ${p.staffName}?\n\nIts ${p.method === 'Bank' ? 'Bank' : 'Cash'} Ledger entry is removed too, and it is no longer deducted from the salary.`,
                          ) && run(() => deleteAllowancePayment(p.id))
                        }
                        className="text-rose-400 hover:text-rose-700 disabled:opacity-30"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Modal open={!!assignFor} onClose={() => setAssignFor(null)} title={assignFor ? `Assign "${assignFor.name}"` : ''} size="max-w-xl">
        {assignFor && (
          <AssignForm
            key={assignFor.id}
            type={assignFor}
            staff={staff}
            current={assignments.filter((x) => x.allowanceId === assignFor.id)}
            onClose={() => setAssignFor(null)}
          />
        )}
      </Modal>
      <Modal
        open={!!payFor}
        onClose={() => setPayFor(null)}
        title={payFor ? `Pay ${payFor.allowance.name} allowance — ${payFor.staffName}` : ''}
        size="max-w-lg"
      >
        {payFor && (
          <PayForm
            key={`${payFor.staffId}-${payFor.allowance.allowanceId}`}
            target={payFor}
            month={month}
            customAmount={customAmount}
            onClose={() => setPayFor(null)}
          />
        )}
      </Modal>
    </>
  );
}

/** Tick the employees who get this allowance; each can have their own rate (empty = the default rate). */
function AssignForm({
  type,
  staff,
  current,
  onClose,
}: {
  type: AllowanceType;
  staff: AllowancesPageData['staff'];
  current: AllowancesPageData['assignments'];
  onClose: () => void;
}) {
  const { pending, run } = useAction();
  const [sel, setSel] = useState<Record<number, string | null>>(() =>
    Object.fromEntries(current.map((c) => [c.staffId, c.rate === null ? '' : String(c.rate)])),
  );
  const ticked = Object.keys(sel).length;
  const unit = type.calc === 'pct' ? '%' : 'Rs.';
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            setAllowanceAssignments(
              type.id,
              Object.entries(sel).map(([staffId, rate]) => ({ staffId: Number(staffId), rate: rate === '' ? null : rate })),
            ),
          onClose,
        );
      }}
    >
      <div className="space-y-3 p-6">
        <p className="text-xs text-slate-500">
          {type.calc === 'manual' ? (
            <>
              <strong>Manual / Discretionary</strong> — tick who can be paid it; the amount is typed each time it is paid.
            </>
          ) : (
            <>
              Default: <strong>{rateText(type)}</strong>. Leave the rate empty to use the default, or type this employee&apos;s own rate ({unit}).
            </>
          )}
        </p>
        <div className="flex gap-3 text-xs">
          <button
            type="button"
            className="font-medium text-blue-600 hover:underline"
            onClick={() => setSel(Object.fromEntries(staff.map((s) => [s.id, sel[s.id] ?? ''])))}
          >
            Select all
          </button>
          <button type="button" className="font-medium text-slate-500 hover:underline" onClick={() => setSel({})}>
            Clear
          </button>
          <span className="ml-auto text-slate-500">{ticked} selected</span>
        </div>
        <div className="max-h-[50vh] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
          {staff.length === 0 && <p className="p-3 text-xs text-slate-400">No active staff.</p>}
          {staff.map((s) => {
            const on = s.id in sel;
            const rate = sel[s.id] ?? '';
            return (
              <label key={s.id} className={`flex items-center gap-3 px-3 py-2 text-sm ${on ? 'bg-blue-50/40' : ''}`}>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) =>
                    setSel((prev) => {
                      const next = { ...prev };
                      if (e.target.checked) next[s.id] = '';
                      else delete next[s.id];
                      return next;
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300"
                />
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-slate-800">{s.name}</span>
                  <span className="ml-1.5 text-xs text-slate-500">
                    {s.employeeNo ? `${s.employeeNo} • ` : ''}
                    {s.role}
                  </span>
                </span>
                {on && type.calc !== 'manual' && (
                  <div className="relative w-32">
                    <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-[11px] text-slate-400">{unit}</span>
                    <input
                      type="number"
                      min={0}
                      max={type.calc === 'pct' ? 100 : undefined}
                      step="0.01"
                      value={rate}
                      onChange={(e) => setSel((prev) => ({ ...prev, [s.id]: e.target.value }))}
                      placeholder={String(type.defaultRate)}
                      title="Own rate — empty = default"
                      className={`${inputCls} py-1 pl-8 text-right text-xs`}
                    />
                  </div>
                )}
              </label>
            );
          })}
        </div>
      </div>
      <ModalFooter onCancel={onClose} submitLabel="Save Employees" pending={pending} />
    </form>
  );
}

/** Pay an allowance now: Cash → Cash Ledger, Bank → Bank Ledger withdrawal (both category "Allowances"). */
function PayForm({ target, month, customAmount, onClose }: { target: PayTarget; month: string; customAmount: boolean; onClose: () => void }) {
  const { pending, run } = useAction();
  const banks = usePaymentBanks();
  const a = target.allowance;
  const due = Math.max(0, Math.round((a.amount - a.paid) * 100) / 100);
  const [date, setDate] = useState(isoDate());
  const [amount, setAmount] = useState(due ? String(due) : '');
  const [method, setMethod] = useState<SalaryPayMethod>('Cash');
  const [bankId, setBankId] = useState(0);
  const [note, setNote] = useState('');
  const bank = bankId || (banks.length === 1 ? banks[0].id : 0);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            recordAllowancePayment({
              staffId: target.staffId,
              allowanceId: a.allowanceId,
              month,
              date,
              amount,
              method,
              bankId: method === 'Bank' ? bank : null,
              note,
            }),
          onClose,
        );
      }}
    >
      <div className="space-y-3 p-6">
        {a.manual ? (
          <p className="text-xs text-slate-600">
            Manual / Discretionary allowance — type the amount being paid{a.paid > 0 && <> (already paid {formatLKR(a.paid)} this month)</>}. It is added to{' '}
            {target.staffName}&apos;s {monthLabel(month)} payslip and deducted from the salary, as it is paid now.
          </p>
        ) : (
        <p className="text-xs text-slate-600">
          {monthLabel(month)}: {formatLKR(a.amount)}
          {a.days !== null && <> ({daysText(a.days)} so far)</>}
          {a.paid > 0 && <> • already paid {formatLKR(a.paid)}</>} • still due <strong>{formatLKR(due)}</strong>. What is paid here is deducted from{' '}
          {target.staffName}&apos;s {monthLabel(month)} salary.
        </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Date</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Amount (LKR)</label>
            <input
              type="number"
              min={0.01}
              max={customAmount || a.manual ? undefined : due}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              className={inputCls}
            />
            {customAmount && !a.manual && Number(amount) > due && (
              <p className="mt-1 text-[11px] text-amber-700">Custom amount — the allowance on the payslip goes up to match.</p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
            Paid by
            <InfoTip>
              {method === 'Cash'
                ? 'Cash: recorded in the Cash Ledger under the Allowances category (cash in hand goes down).'
                : 'Bank: recorded in the Bank Ledger as a withdrawal, category Allowances — cash in hand is not changed.'}
            </InfoTip>
          </span>
          {(['Cash', 'Bank'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMethod(m)}
              className={`rounded-lg border px-3 py-1 text-xs font-semibold ${method === m ? 'border-emerald-500 bg-white text-emerald-800 ring-2 ring-emerald-500/20' : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'}`}
            >
              {m}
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
        </div>
        <div>
          <label className={labelCls}>Note (optional)</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={150} className={inputCls} />
        </div>
      </div>
      <ModalFooter onCancel={onClose} submitLabel="Pay Allowance" variant="success" pending={pending} disabled={method === 'Bank' && !bank} />
    </form>
  );
}
