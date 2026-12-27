'use client';

import { useEffect, useMemo, useState } from 'react';
import { recordSupplierPayment } from '@/actions/purchases';
import { listOpenSupplierBills } from '@/actions/supplier-accounts';
import { SearchSelect } from './SearchSelect';
import { ModalFooter, inputCls, labelCls, useAction } from './ui';
import { usePaymentBanks } from './usePaymentBanks';
import { InfoTip } from './InfoTip';
import { formatLKR, isoDate } from '@/lib/format';
import type { SupplierOpenBill } from '@/lib/supplier-accounts';

/**
 * Bank / Cash Ledger → "Supplier Payment": pay a supplier against one of their bills. Saved as a supplier payment, so
 * it is filed under that supplier (Supplier Ledger debit, bill balance down) and lands in the ledger it was made from:
 * a Bank Ledger withdrawal (Bank Transfer / Cheque) or a Cash Ledger line (Cash).
 */
export function SupplierPaymentEntryForm({
  ledger,
  defaultBankId = 0,
  defaultDate,
  onDone,
  onCancel,
}: {
  ledger: 'bank' | 'cash';
  defaultBankId?: number;
  defaultDate?: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { pending, run } = useAction();
  const banks = usePaymentBanks();
  const [bills, setBills] = useState<SupplierOpenBill[] | null>(null);
  const [error, setError] = useState('');
  const [supplierId, setSupplierId] = useState(0);
  const [billId, setBillId] = useState(0);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(defaultDate ?? isoDate());
  const [method, setMethod] = useState<'Bank Transfer' | 'Cheque'>('Bank Transfer');
  const [bankId, setBankId] = useState(defaultBankId);
  const [chequeNo, setChequeNo] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    let alive = true;
    listOpenSupplierBills()
      .then((b) => alive && setBills(b))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : 'Could not load supplier bills.'));
    return () => {
      alive = false;
    };
  }, []);

  const suppliers = useMemo(() => {
    const m = new Map<number, { name: string; owed: number; count: number }>();
    for (const b of bills ?? []) {
      const s = m.get(b.supplierId) ?? { name: b.supplierName, owed: 0, count: 0 };
      s.owed += b.balance;
      s.count += 1;
      m.set(b.supplierId, s);
    }
    return [...m.entries()].map(([id, s]) => ({ value: id, label: s.name, hint: `${s.count} bill(s) • owed ${formatLKR(s.owed)}` }));
  }, [bills]);
  const supplierBills = (bills ?? []).filter((b) => b.supplierId === supplierId);
  const bill = supplierBills.find((b) => b.id === billId) ?? null;
  const amt = Number(amount) || 0;
  const bank = bankId || (banks.length === 1 ? banks[0].id : 0);
  const today = isoDate();
  // Only a cheque may be dated ahead (post-dated); cash and transfers are paid today or earlier.
  const chequeAhead = ledger === 'bank' && method === 'Cheque';

  const pickBill = (b: SupplierOpenBill | undefined) => {
    setBillId(b?.id ?? 0);
    setAmount(b ? String(b.balance) : '');
  };

  if (error) return <p className="text-sm text-rose-600">{error}</p>;
  if (!bills) return <p className="text-sm text-slate-500">Loading supplier bills…</p>;
  if (!bills.length)
    return (
      <div className="space-y-3">
        <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
          No supplier owes a balance — every credit and cheque bill is paid. New bills are added in Purchases.
        </p>
        <button type="button" onClick={onCancel} className="text-xs font-semibold text-blue-600 hover:underline">
          Close
        </button>
      </div>
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!bill) return;
        run(
          () =>
            recordSupplierPayment(bill.id, {
              amount: amt,
              date,
              method: ledger === 'cash' ? 'Cash' : method,
              bankId: ledger === 'cash' ? null : bank,
              chequeNo: ledger === 'bank' && method === 'Cheque' ? chequeNo : undefined,
              note,
            }),
          onDone,
        );
      }}
      className="space-y-3"
    >
      <div>
        <label className={labelCls}>
          Supplier *{' '}
          <InfoTip>Only suppliers with credit or cheque bills still owed are listed. The payment is filed under this supplier.</InfoTip>
        </label>
        <SearchSelect
          options={suppliers}
          value={supplierId}
          onChange={(v) => {
            setSupplierId(v);
            pickBill((bills ?? []).find((b) => b.supplierId === v));
          }}
          placeholder="Choose the supplier…"
        />
      </div>
      {supplierId > 0 && (
        <div>
          <label className={labelCls}>Bill *</label>
          <select value={billId} onChange={(e) => pickBill(supplierBills.find((b) => b.id === Number(e.target.value)))} required className={inputCls}>
            {supplierBills.map((b) => (
              <option key={b.id} value={b.id}>
                {b.billNo ? `Invoice ${b.billNo}` : 'Invoice (no number)'} • {b.billDate} • owed {formatLKR(b.balance)}
                {b.dueDate && b.dueDate < today ? ' • overdue' : ''}
              </option>
            ))}
          </select>
        </div>
      )}
      {ledger === 'bank' && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Method *</label>
            <select value={method} onChange={(e) => setMethod(e.target.value as typeof method)} className={inputCls}>
              <option>Bank Transfer</option>
              <option>Cheque</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Bank *</label>
            <select value={bank} onChange={(e) => setBankId(Number(e.target.value))} required className={inputCls}>
              <option value={0} disabled>
                Choose…
              </option>
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      {ledger === 'bank' && method === 'Cheque' && (
        <div>
          <label className={labelCls}>Cheque no. *</label>
          <input value={chequeNo} onChange={(e) => setChequeNo(e.target.value)} required maxLength={50} className={inputCls} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Date *</label>
          <input type="date" required max={chequeAhead ? undefined : today} value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
          {chequeAhead && date > today && <p className="mt-1 text-[11px] text-blue-700">Post-dated cheque — withdrawn on {date}.</p>}
          {!chequeAhead && date > today && <p className="mt-1 text-[11px] text-rose-600">Only a cheque can be dated in the future.</p>}
        </div>
        <div>
          <label className={labelCls}>Amount (LKR) *</label>
          <input
            type="number"
            required
            min={0.01}
            max={bill?.balance}
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={inputCls}
          />
        </div>
      </div>
      {bill && amt > 0 && amt < bill.balance && <p className="-mt-1 text-[11px] text-slate-500">Part payment — {formatLKR(bill.balance - amt)} stays owed on this bill.</p>}
      <div>
        <label className={labelCls}>Note</label>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} placeholder="Optional" className={inputCls} />
      </div>
      <ModalFooter
        onCancel={onCancel}
        submitLabel={bill ? `Pay ${formatLKR(amt)} to ${bill.supplierName}` : 'Pay supplier'}
        pending={pending}
        disabled={!bill || amt <= 0 || amt > bill.balance + 0.005 || (ledger === 'bank' && !bank)}
      />
    </form>
  );
}
