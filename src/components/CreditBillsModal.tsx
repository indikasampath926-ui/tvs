'use client';

import { useEffect, useState } from 'react';
import { getUnpaidInvoices } from '@/actions/billing';
import { formatLKR } from '@/lib/format';
import type { Invoice } from '@/lib/types';
import { InvoiceDocument, invoiceBalance } from './InvoicePrint';
import { Modal } from './ui';

/** All of a customer's unpaid credit bills, one below the other on one scrolling sheet. */
export function CreditBillsModal({ open, customerId, name, onClose }: { open: boolean; customerId: number; name?: string; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title={`Unpaid credit bills — ${name ?? 'customer'}`} size="max-w-3xl">
      {open && <CreditBills key={customerId} customerId={customerId} />}
    </Modal>
  );
}

function CreditBills({ customerId }: { customerId: number }) {
  const [bills, setBills] = useState<Invoice[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    getUnpaidInvoices(customerId)
      .then((list) => alive && setBills(list))
      .catch(() => alive && setError('Could not load the bills.'));
    return () => {
      alive = false;
    };
  }, [customerId]);

  if (error) return <p className="p-6 text-sm text-rose-600">{error}</p>;
  if (!bills) return <p className="p-6 text-sm text-slate-400">Loading…</p>;
  if (!bills.length) return <p className="p-6 text-sm text-slate-500">No unpaid bills.</p>;

  const total = bills.reduce((s, b) => s + invoiceBalance(b), 0);
  return (
    <div className="space-y-6 bg-slate-100 p-4 sm:p-6">
      <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
        {bills.length} unpaid bill{bills.length === 1 ? '' : 's'} • Total balance: <strong>{formatLKR(total)}</strong>
      </p>
      {bills.map((b, i) => (
        <div key={b.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-100 bg-rose-50/60 px-4 py-2 text-xs">
            <span className="font-semibold text-slate-700">
              Bill {i + 1} of {bills.length} — {b.invoiceNumber}
            </span>
            <span className="text-rose-700">
              Balance <strong>{formatLKR(invoiceBalance(b))}</strong>
              {b.dueDate && <> • due {b.dueDate}</>}
            </span>
          </div>
          <InvoiceDocument inv={b} printable={false} />
        </div>
      ))}
    </div>
  );
}
