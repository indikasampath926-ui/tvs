'use client';

import { useState } from 'react';
import { setChequeStatus } from '@/actions/purchases';
import { usePaymentBanks } from '@/components/usePaymentBanks';
import { Modal, ModalFooter, inputCls, labelCls, useAction } from '@/components/ui';
import { formatLKR, isoDate } from '@/lib/format';

/** A cheque being marked Paid: what it settles and where its money comes from. */
export interface ClearCheque {
  kind: 'bill' | 'payment';
  id: number;
  supplier: string;
  billNo: string | null;
  chequeNo: string | null;
  /** Bank written on the cheque bill (to pre-select the matching Bank Ledger bank). */
  bank: string | null;
  date: string;
  /** Amount the cheque settles now (bill balance, or the cheque payment). */
  amount: number;
}

/**
 * Upcoming Cheques → Paid: the cheque has cleared. Records the payment (Supplier Ledger debit, bill Paid) and the
 * withdrawal from the chosen bank (Bank Ledger) in one step.
 */
export function ClearChequeModal({ cheque, onClose }: { cheque: ClearCheque | null; onClose: () => void }) {
  return (
    <Modal open={!!cheque} onClose={onClose} title={`Mark cheque${cheque?.chequeNo ? ` #${cheque.chequeNo}` : ''} as Paid`} size="max-w-md">
      {cheque && <ClearForm key={`${cheque.kind}${cheque.id}`} cheque={cheque} onClose={onClose} />}
    </Modal>
  );
}

function ClearForm({ cheque, onClose }: { cheque: ClearCheque; onClose: () => void }) {
  const banks = usePaymentBanks();
  const { pending, run } = useAction();
  const [bankId, setBankId] = useState(0);
  const [date, setDate] = useState(() => isoDate());
  // Pre-select the bank named on the cheque, or the only bank.
  const written = cheque.bank?.trim().toLowerCase() ?? '';
  const guess = banks.find((b) => written && (b.label.toLowerCase().includes(written) || written.includes(b.label.toLowerCase().split(' ')[0])))?.id;
  const bank = bankId || guess || (banks.length === 1 ? banks[0].id : 0);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => setChequeStatus(cheque.kind, cheque.id, 'Done', { bankId: bank, date }), onClose);
      }}
      className="space-y-4 p-6"
    >
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
        <p className="font-semibold text-slate-900">{cheque.supplier}</p>
        <p className="text-xs text-slate-600">
          {cheque.billNo ? `Invoice ${cheque.billNo} • ` : ''}Cheque{cheque.chequeNo ? ` #${cheque.chequeNo}` : ''} dated {cheque.date}
          {cheque.bank ? ` • ${cheque.bank}` : ''}
        </p>
        <p className="mt-2 text-xs text-slate-500">Amount</p>
        <p className="text-lg font-bold text-slate-900">{formatLKR(cheque.amount)}</p>
      </div>
      <ul className="space-y-1 text-xs text-slate-600">
        {cheque.kind === 'bill' && <li>✓ Recorded as a Cheque payment — the supplier&apos;s balance in the Supplier Ledger goes down and the bill becomes Paid.</li>}
        <li>✓ Withdrawn from the bank below in the Bank Ledger (category Supplier Payment).</li>
        <li className="text-slate-400">Setting it back to Pending later removes both again.</li>
      </ul>
      <div>
        <label className={labelCls}>Paid from bank *</label>
        {banks.length ? (
          <select value={bank} onChange={(e) => setBankId(Number(e.target.value))} required className={inputCls}>
            <option value={0} disabled>
              Choose the bank…
            </option>
            {banks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        ) : (
          <p className="text-xs text-rose-600">No banks yet — add one in the Bank Ledger first.</p>
        )}
      </div>
      <div>
        <label className={labelCls}>Cleared on *</label>
        <input type="date" required max={isoDate()} value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
      </div>
      <ModalFooter onCancel={onClose} submitLabel={`Mark Paid — ${formatLKR(cheque.amount)}`} pending={pending} disabled={!bank || !date} variant="success" />
    </form>
  );
}
