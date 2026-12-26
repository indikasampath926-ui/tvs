'use client';

import { useState } from 'react';
import { Undo2 } from 'lucide-react';
import { reverseInvoicePaymentAction } from '@/actions/billing';
import { useCan } from '@/components/Permissions';
import { EmptyRow, Modal, theadRowCls, useAction } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { formatLKR } from '@/lib/format';
import type { Invoice } from '@/lib/types';

/**
 * Payments taken on an invoice, each with Reverse (Invoices Edit privilege): the payment comes off the bill, that amount goes
 * back on credit, and its Bank Ledger entry (bank payments) or Cash Ledger line (cash) goes with it.
 */
export function InvoicePaymentsModal({ invoice, open, onClose }: { invoice: Invoice; open: boolean; onClose: () => void }) {
  const can = useCan();
  const { pending, run } = useAction();
  // The invoice passed in may be a snapshot: hide reversed lines straight away.
  const [reversed, setReversed] = useState<number[]>([]);
  const payments = invoice.payments.filter((p) => !reversed.includes(p.id));
  const total = payments.reduce((s, p) => s + Number(p.amount), 0);

  return (
    <Modal open={open} onClose={onClose} title={`Payments — ${invoice.invoiceNumber}`} size="max-w-2xl">
      <div className="space-y-3 p-5">
        <div className="overflow-hidden rounded-lg border border-slate-200">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Method</th>
                <th className="px-3 py-2">Note</th>
                <th className="px-3 py-2 text-right">Amount</th>
                {can('billing', 'edit') && (
                  <th className="w-24 px-3 py-2 text-right">
                    <InfoTip>A payment taken by mistake can be reversed here. To change it, reverse it and take the payment again (Record Payment, or the invoice form).</InfoTip>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payments.length === 0 && <EmptyRow colSpan={5}>No payments on this invoice.</EmptyRow>}
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2 text-xs whitespace-nowrap text-slate-600">{p.date}</td>
                  <td className="px-3 py-2">
                    <span className="font-medium text-slate-800">{p.method}</span>
                    {p.bankName && <div className="text-[11px] text-slate-500">into {p.bankName} • in the Bank Ledger</div>}
                    {p.method === 'Cash' && <div className="text-[11px] text-slate-500">in the Cash Ledger</div>}
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-500">{p.note}</td>
                  <td className="px-3 py-2 text-right font-semibold whitespace-nowrap text-emerald-700">{formatLKR(p.amount)}</td>
                  {can('billing', 'edit') && (
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        disabled={pending}
                        title="Reverse this payment"
                        onClick={() =>
                          confirm(
                            `Reverse the ${p.method} payment of ${formatLKR(p.amount)} on ${invoice.invoiceNumber}?\n\n${formatLKR(p.amount)} goes back on the customer's credit${
                              p.bankName
                                ? `, and it is removed from ${p.bankName} in the Bank Ledger`
                                : p.method === 'Cash'
                                  ? ', and it leaves the Cash Ledger'
                                  : ''
                            }.`,
                          ) &&
                          run(
                            () => reverseInvoicePaymentAction(p.id),
                            () => setReversed((r) => [...r, p.id]),
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                      >
                        <Undo2 className="h-3.5 w-3.5" /> Reverse
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
            {payments.length > 0 && (
              <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
                <tr>
                  <td colSpan={3} className="px-3 py-2 text-right font-semibold text-slate-600">
                    Total paid
                  </td>
                  <td className="px-3 py-2 text-right font-bold text-slate-900">{formatLKR(total)}</td>
                  {can('billing', 'edit') && <td />}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </Modal>
  );
}
