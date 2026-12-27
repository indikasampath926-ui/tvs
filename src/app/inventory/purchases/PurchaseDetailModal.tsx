'use client';

import { Badge, Modal } from '@/components/ui';
import { formatLKR } from '@/lib/format';
import type { Part, PurchaseInvoice } from '@/lib/types';

const TYPE_CLS: Record<PurchaseInvoice['paymentType'], string> = {
  Cash: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Credit: 'border-amber-200 bg-amber-50 text-amber-800',
  Cheque: 'border-blue-200 bg-blue-50 text-blue-700',
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "2026-12-27 13:02:05" → "1:02:05 PM". */
function clockTime(stamp: string): string {
  const m = /(\d{2}):(\d{2})(?::(\d{2}))?/.exec(stamp.slice(11));
  if (!m) return '—';
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]}${m[3] ? `:${m[3]}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Supplier Ledger → an invoice no.: the bill's full line-item breakdown, totals and payments. */
export function PurchaseDetailModal({ bill, parts, onClose }: { bill: PurchaseInvoice | null; parts: Part[]; onClose: () => void }) {
  return (
    <Modal open={!!bill} onClose={onClose} title={bill ? `Supplier Invoice ${bill.billNo ? `#${bill.billNo}` : '(no number)'} — ${bill.supplierName}` : ''} size="max-w-4xl">
      {bill && <Details bill={bill} parts={parts} />}
    </Modal>
  );
}

function Details({ bill, parts }: { bill: PurchaseInvoice; parts: Part[] }) {
  const sku = new Map(parts.map((p) => [p.id, p.sku]));
  const gross = round2(bill.items.reduce((s, i) => s + i.qty * i.unitCost, 0));
  const discount = round2(bill.items.reduce((s, i) => s + (Number(i.discount) || 0), 0));
  const qty = bill.items.reduce((s, i) => s + i.qty, 0);
  const balance = round2(bill.total - bill.paidAmount);
  const entered = bill.createdAt?.slice(0, 10) ?? '';
  const info: [string, string | null][] = [
    ['Delivery date', bill.deliveryDate],
    ['CO no.', bill.orderNo],
    [bill.paymentType === 'Cheque' ? 'Cheque date' : 'Pay by', bill.dueDate],
    ['Credit period', bill.creditDays !== null ? `${bill.creditDays} days` : null],
    ['Cheque', bill.paymentType === 'Cheque' ? [bill.chequeNo && `#${bill.chequeNo}`, bill.chequeBank, bill.chequeStatus].filter(Boolean).join(' • ') : null],
  ];

  return (
    <div className="space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
        <div>
          <p className="text-[10px] font-semibold text-slate-400 uppercase">Supplier</p>
          <p className="text-sm font-bold text-slate-900">{bill.supplierName}</p>
          {bill.supplierPhone && <p className="text-slate-600">{bill.supplierPhone}</p>}
        </div>
        <div className="rounded-lg border border-blue-200 bg-white px-3 py-2">
          <div className="flex gap-5">
            <div>
              <p className="text-[10px] font-semibold text-slate-400 uppercase">Bill Date</p>
              <p className="font-mono text-sm font-bold text-slate-900">{bill.billDate}</p>
            </div>
            <div title={bill.createdAt ? `Entered ${bill.createdAt}` : undefined}>
              <p className="text-[10px] font-semibold text-slate-400 uppercase">Bill Time</p>
              <p className="font-mono text-sm font-bold text-slate-900">{bill.createdAt ? clockTime(bill.createdAt) : '—'}</p>
            </div>
          </div>
          {entered && entered !== bill.billDate && <p className="mt-0.5 text-[10px] text-slate-500">Entered on {entered}</p>}
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3">
          {info
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k}>
                <dt className="text-[10px] font-semibold text-slate-400 uppercase">{k}</dt>
                <dd className="font-medium text-slate-800">{v}</dd>
              </div>
            ))}
        </dl>
        <div className="flex flex-col items-end gap-1">
          <Badge cls={TYPE_CLS[bill.paymentType]}>{bill.paymentType}</Badge>
          <Badge cls={bill.status === 'Done' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-800'}>
            {bill.status === 'Done' ? 'Paid' : balance > 0 ? 'Unpaid' : bill.status}
          </Badge>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase">
            <tr>
              <th className="px-3 py-2">#</th>
              <th className="px-3 py-2">Part No.</th>
              <th className="px-3 py-2">Part Name</th>
              <th className="px-3 py-2 text-right">Qty</th>
              <th className="px-3 py-2 text-right">Unit Cost</th>
              <th className="px-3 py-2 text-right">Gross</th>
              <th className="px-3 py-2 text-right">Discount</th>
              <th className="px-3 py-2 text-right">Line Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {bill.items.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-5 text-center text-slate-400">
                  This invoice has no item lines.
                </td>
              </tr>
            )}
            {bill.items.map((i, idx) => {
              const lineGross = round2(i.qty * i.unitCost);
              const d = Number(i.discount) || 0;
              return (
                <tr key={idx} className="align-top">
                  <td className="px-3 py-2 text-slate-400">{idx + 1}</td>
                  <td className="px-3 py-2 font-mono whitespace-nowrap text-slate-600">{(i.partId && sku.get(i.partId)) || '—'}</td>
                  <td className="px-3 py-2 font-medium break-words text-slate-900">{i.name}</td>
                  <td className="px-3 py-2 text-right font-semibold">{i.qty}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{formatLKR(i.unitCost)}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap text-slate-600">{formatLKR(lineGross)}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap text-rose-600">{d ? `- ${formatLKR(d)}` : '—'}</td>
                  <td className="px-3 py-2 text-right font-semibold whitespace-nowrap">{formatLKR(round2(lineGross - d))}</td>
                </tr>
              );
            })}
          </tbody>
          {bill.items.length > 0 && (
            <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
              <tr>
                <td className="px-3 py-2" colSpan={3}>
                  {bill.items.length} line(s)
                </td>
                <td className="px-3 py-2 text-right">{qty}</td>
                <td />
                <td className="px-3 py-2 text-right whitespace-nowrap">{formatLKR(gross)}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap text-rose-600">{discount ? `- ${formatLKR(discount)}` : '—'}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap">{formatLKR(bill.total)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="grid gap-4 sm:grid-cols-[1fr_16rem]">
        <div>
          <h4 className="mb-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase">Payments ({bill.payments.length})</h4>
          {bill.payments.length === 0 ? (
            <p className="text-xs text-slate-400">No payments yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
              {bill.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    <span className="font-medium text-slate-800">{p.date}</span> • {p.method}
                    {p.chequeNo ? ` #${p.chequeNo}` : ''}
                    {p.bankName ? ` • ${p.bankName}` : ''}
                    {p.method === 'Cheque' && p.chequeStatus === 'Pending' && <span className="ml-1 font-semibold text-blue-700">(not cleared)</span>}
                    {p.note && <span className="block text-[11px] text-slate-500">{p.note}</span>}
                  </span>
                  <span className="font-semibold text-emerald-700">{formatLKR(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
          {bill.note && <p className="mt-2 text-xs text-slate-600">Note: {bill.note}</p>}
        </div>
        <div className="space-y-1.5 rounded-lg border border-slate-200 p-3 text-xs">
          <Row label="Gross" value={formatLKR(gross)} />
          <Row label="Line discounts" value={discount ? `- ${formatLKR(discount)}` : formatLKR(0)} />
          <Row label="Invoice total" value={formatLKR(bill.total)} strong />
          <Row label="Paid" value={formatLKR(bill.paidAmount)} />
          <Row label="Balance due" value={formatLKR(Math.max(0, balance))} strong cls={balance > 0.005 ? 'text-amber-700' : 'text-emerald-700'} />
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, strong, cls = '' }: { label: string; value: string; strong?: boolean; cls?: string }) {
  return (
    <div className={`flex justify-between ${strong ? 'border-t border-slate-200 pt-1.5 font-bold text-slate-900' : 'text-slate-600'} ${cls}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
