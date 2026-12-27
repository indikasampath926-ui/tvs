'use client';

import { useState } from 'react';
import { Banknote, Trash2 } from 'lucide-react';
import { deleteSupplierPayment, recordSupplierPayment } from '@/actions/purchases';
import { formatLKR, isoDate } from '@/lib/format';
import type { PurchaseInvoice, SupplierPayMethod } from '@/lib/types';
import { useCan } from './Permissions';
import { usePaymentBanks } from './usePaymentBanks';
import { Badge, Modal, ModalFooter, btn, inputCls, labelCls, useAction } from './ui';
import { InfoTip } from '@/components/InfoTip';

const METHODS: SupplierPayMethod[] = ['Cash', 'Bank Transfer', 'Cheque'];
const STATUS_CLS = {
  Pending: 'border-amber-200 bg-amber-50 text-amber-800',
  'In Progress': 'border-blue-200 bg-blue-50 text-blue-700',
  Done: 'border-emerald-200 bg-emerald-50 text-emerald-700',
} as const;
const STATUS_TEXT = { Pending: 'Unpaid', 'In Progress': 'Part paid', Done: 'Paid' } as const;

/** Status cell for a supplier bill: Unpaid / Part paid / Paid, the balance, and a Pay button (opens the payment window). */
export function SupplierPayCell({ bill }: { bill: PurchaseInvoice }) {
  const [open, setOpen] = useState(false);
  const can = useCan();
  const balance = Math.round((bill.total - bill.paidAmount) * 100) / 100;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge cls={STATUS_CLS[bill.status]}>{STATUS_TEXT[bill.status]}</Badge>
        {balance > 0 && can('purchases', 'edit') && (
          <button type="button" onClick={() => setOpen(true)} className={btn('success', 'sm')}>
            <Banknote className="h-3.5 w-3.5" /> Pay
          </button>
        )}
      </div>
      {bill.paidAmount > 0 && balance > 0 && <div className="text-[11px] text-slate-500">Balance {formatLKR(balance)}</div>}
      {bill.payments.length > 0 && (
        <button type="button" onClick={() => setOpen(true)} className="text-[11px] text-blue-600 hover:underline">
          {bill.payments.length} payment{bill.payments.length === 1 ? '' : 's'}
          {bill.paidDate ? ` • paid ${bill.paidDate}` : ''}
        </button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={`Pay Supplier — ${bill.supplierName}${bill.billNo ? ` (#${bill.billNo})` : ''}`} size="max-w-lg">
        {open && <PayForm bill={bill} onClose={() => setOpen(false)} />}
      </Modal>
    </div>
  );
}

function PayForm({ bill, onClose }: { bill: PurchaseInvoice; onClose: () => void }) {
  const balance = Math.round((bill.total - bill.paidAmount) * 100) / 100;
  const [amount, setAmount] = useState(balance > 0 ? String(balance) : '');
  const [method, setMethod] = useState<SupplierPayMethod>(bill.paymentType === 'Cheque' ? 'Cheque' : 'Cash');
  const [date, setDate] = useState(isoDate());
  const [chequeNo, setChequeNo] = useState(bill.paymentType === 'Cheque' ? (bill.chequeNo ?? '') : '');
  const [note, setNote] = useState('');
  // Bank Transfer / Cheque: the bank it is paid from — a Bank Ledger withdrawal is recorded for it.
  const banks = usePaymentBanks();
  const [bankId, setBankId] = useState(0);
  const bank = bankId || (banks.length === 1 ? banks[0].id : 0);
  const fromBank = method !== 'Cash';
  const can = useCan();
  const { pending, run } = useAction();
  const amt = Number(amount) || 0;
  const today = isoDate();
  // Only a cheque may be dated ahead (a post-dated cheque); cash and transfers are paid today or earlier.
  const postDated = method === 'Cheque' && date > today;
  const futureNotCheque = method !== 'Cheque' && date > today;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => recordSupplierPayment(bill.id, { amount: amt, method, date, chequeNo, bankId: fromBank ? bank : null, note }), onClose);
      }}
      className="space-y-4 p-6"
    >
      <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-center text-xs">
        <div>
          <p className="text-slate-500">Bill total</p>
          <p className="text-sm font-bold text-slate-900">{formatLKR(bill.total)}</p>
        </div>
        <div>
          <p className="text-slate-500">Paid</p>
          <p className="text-sm font-bold text-emerald-700">{formatLKR(bill.paidAmount)}</p>
        </div>
        <div>
          <p className="text-slate-500">Balance</p>
          <p className={`text-sm font-bold ${balance > 0 ? 'text-rose-600' : 'text-slate-900'}`}>{formatLKR(balance)}</p>
        </div>
      </div>

      {bill.payments.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-slate-200">
          <p className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Payments</p>
          <ul className="divide-y divide-slate-100 text-xs">
            {bill.payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="text-slate-600">
                  {p.date} • <strong className="text-slate-800">{p.method}</strong>
                  {p.chequeNo && ` #${p.chequeNo}`}
                  {p.bankName && <span className="text-slate-500"> • {p.bankName}</span>}
                  {p.note && <span className="text-slate-400"> — {p.note}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <strong className="text-slate-900">{formatLKR(p.amount)}</strong>
                  {bill.paymentType !== 'Cash' && can('purchases', 'edit') && (
                    <button
                      type="button"
                      title="Remove this payment"
                      disabled={pending}
                      onClick={() =>
                        confirm(
                          `Remove the ${p.method} payment of ${formatLKR(p.amount)} on ${p.date}?${p.method === 'Cash' ? '\n\nIt is taken off the Cash Ledger too.' : p.bankName ? `\n\nIts withdrawal from ${p.bankName} is taken off the Bank Ledger too.` : ''}`,
                        ) && run(() => deleteSupplierPayment(p.id))
                      }
                      className="text-slate-300 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {balance > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>
                Amount (LKR) * <InfoTip>Less than the balance = part payment.</InfoTip>
              </label>
              <input
                required
                type="number"
                min={0.01}
                max={balance}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Payment Date *</label>
              <input
                required
                type="date"
                max={method === 'Cheque' ? undefined : today}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={inputCls}
              />
              {postDated && <p className="mt-1 text-[11px] text-blue-700">Post-dated cheque — the bank withdrawal is dated {date}.</p>}
              {futureNotCheque && <p className="mt-1 text-[11px] text-rose-600">Only a cheque can be dated in the future.</p>}
            </div>
          </div>
          <div>
            <label className={labelCls}>Paid By *</label>
            <div className="grid grid-cols-3 gap-2">
              {METHODS.map((m) => (
                <label
                  key={m}
                  className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-medium ${
                    method === m ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <input type="radio" name="method" checked={method === m} onChange={() => setMethod(m)} className="sr-only" />
                  {m}
                </label>
              ))}
            </div>
            <p className={`mt-1.5 text-[11px] ${method === 'Cash' ? 'text-amber-700' : 'text-slate-500'}`}>
              {method === 'Cash'
                ? `Cash — taken out of the Cash Ledger on ${date || 'the payment date'}.`
                : `${method} — recorded in the Bank Ledger as a withdrawal from the bank below on ${date || 'the payment date'} (category Supplier Payment). Cash in hand is not changed.${postDated ? ' Until then the bank balance is not reduced — the cheque is listed in Upcoming Cheques and under the bank as post-dated.' : ''}`}
            </p>
          </div>
          {fromBank && (
            <div>
              <label className={labelCls}>Paid From (Bank) *</label>
              {banks.length ? (
                <select required value={bank} onChange={(e) => setBankId(Number(e.target.value))} className={inputCls}>
                  <option value={0}>— Pick the bank —</option>
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-[11px] text-rose-600">No banks yet — add one in the Bank Ledger first.</p>
              )}
            </div>
          )}
          {method === 'Cheque' && (
            <div>
              <label className={labelCls}>Cheque No *</label>
              <input required value={chequeNo} onChange={(e) => setChequeNo(e.target.value)} maxLength={50} className={inputCls} />
            </div>
          )}
          <div>
            <label className={labelCls}>Note</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} placeholder="Optional" className={inputCls} />
          </div>
          <ModalFooter
            onCancel={onClose}
            submitLabel={amt > 0 && amt < balance ? `Pay ${formatLKR(amt)} (part)` : `Pay ${formatLKR(amt || balance)}`}
            pending={pending}
            disabled={amt <= 0 || amt > balance || (fromBank && !bank) || futureNotCheque}
            variant="success"
          />
        </>
      ) : (
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className={btn('secondary')}>
            Close
          </button>
        </div>
      )}
    </form>
  );
}
