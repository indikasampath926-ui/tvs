'use client';

import { useRouter } from 'next/navigation';
import { Printer } from 'lucide-react';
import { Badge, EmptyRow, btn, cardCls, inputCls, theadRowCls } from '@/components/ui';
import { useBusiness } from '@/components/BusinessProfile';
import { formatLKR, isoDate } from '@/lib/format';
import { printDocument } from '@/lib/print';
import type { SalesReport } from '@/lib/types';

const METHOD_LABEL: Record<string, string> = { Cash: 'Cash', Card: 'Card / POS', 'Bank Transfer': 'Bank Transfer' };
const STATUS_CLS: Record<string, string> = {
  Paid: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  'Partial Credit': 'border-amber-200 bg-amber-50 text-amber-800',
  'Unpaid Credit': 'border-rose-200 bg-rose-50 text-rose-700',
};

/** Quick ranges for the date pickers. */
export function presets() {
  const today = isoDate();
  const month = today.slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const prevEnd = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
  return [
    { label: 'Today', from: today, to: today },
    { label: 'Last 7 days', from: isoDate(-6), to: today },
    { label: 'This month', from: `${month}-01`, to: today },
    { label: 'Last month', from: `${prev}-01`, to: prevEnd },
  ];
}

export function ReportsView({ report: r }: { report: SalesReport }) {
  const biz = useBusiness();
  const router = useRouter();
  const go = (from: string, to: string) => router.push(`/reports?type=sales&from=${from}&to=${to}`);

  const stat = (label: string, value: string, sub?: string, tone = 'text-slate-900') => (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className={`mt-1 text-lg font-bold ${tone}`}>{value}</p>
      {sub && <p className="text-[11px] text-slate-400">{sub}</p>}
    </div>
  );

  return (
    <>
      <div className={`${cardCls} no-print flex flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-slate-900">Sales &amp; Income Summary</span>
          <input type="date" value={r.from} max={r.to} onChange={(e) => e.target.value && go(e.target.value, r.to)} className={`${inputCls} w-auto py-1.5 text-xs`} />
          <span className="text-xs text-slate-400">to</span>
          <input type="date" value={r.to} min={r.from} max={isoDate()} onChange={(e) => e.target.value && go(r.from, e.target.value)} className={`${inputCls} w-auto py-1.5 text-xs`} />
          {presets().map((p) => (
            <button
              key={p.label}
              onClick={() => go(p.from, p.to)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium ${p.from === r.from && p.to === r.to ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <button onClick={() => printDocument('A4')} className={btn('primary', 'sm')}>
          <Printer className="h-3.5 w-3.5" /> Print Report
        </button>
      </div>

      <div id="printable-area" className={`${cardCls} space-y-5 p-5`}>
        <div className="border-b border-slate-200 pb-3">
          <h2 className="text-base font-bold text-slate-900">{biz.name} — Sales &amp; Income Summary</h2>
          <p className="text-xs text-slate-500">
            {r.from === r.to ? r.from : `${r.from} to ${r.to}`} • printed {isoDate()}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {stat('Total Sales', formatLKR(r.totalSales), `${r.bills} bills`, 'text-blue-700')}
          {stat('Job Invoices', String(r.jobBills), 'bills from job cards')}
          {stat('Parts Sales', String(r.partsSaleBills), 'counter sales')}
          {stat('Money Received', formatLKR(r.receivedTotal), 'cash, card & bank in the period', 'text-emerald-700')}
          {stat('Spare Parts Sold', formatLKR(r.partsValue), 'after line discounts')}
          {stat('Labour Charges', formatLKR(r.laborValue), 'after line discounts')}
          {stat('Discounts Given', formatLKR(r.lineDiscounts + r.billDiscounts), `${formatLKR(r.lineDiscounts)} lines • ${formatLKR(r.billDiscounts)} bills`, 'text-rose-600')}
          {stat('Credit Still Unpaid', formatLKR(r.creditOutstanding), 'on bills in this period, today', 'text-amber-700')}
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[280px_1fr]">
          <div>
            <h3 className="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">Received by Method</h3>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-slate-100">
                {r.received.length === 0 && (
                  <tr>
                    <td className="py-3 text-xs text-slate-400">No payments received.</td>
                  </tr>
                )}
                {r.received.map((m) => (
                  <tr key={m.method}>
                    <td className="py-1.5 text-slate-700">{METHOD_LABEL[m.method] ?? m.method}</td>
                    <td className="py-1.5 text-right font-semibold">{formatLKR(m.amount)}</td>
                  </tr>
                ))}
              </tbody>
              {r.received.length > 0 && (
                <tfoot className="border-t-2 border-slate-200">
                  <tr>
                    <td className="py-1.5 font-semibold text-slate-600">Total</td>
                    <td className="py-1.5 text-right font-bold text-emerald-700">{formatLKR(r.receivedTotal)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">Day by Day</h3>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className={theadRowCls}>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2 text-center">Bills</th>
                  <th className="px-3 py-2 text-right">Sales</th>
                  <th className="px-3 py-2 text-right">Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {r.days.length === 0 && <EmptyRow colSpan={4}>No sales in this period.</EmptyRow>}
                {r.days.map((d) => (
                  <tr key={d.date}>
                    <td className="px-3 py-1.5 text-slate-700">{d.date}</td>
                    <td className="px-3 py-1.5 text-center">{d.bills}</td>
                    <td className="px-3 py-1.5 text-right font-medium">{formatLKR(d.sales)}</td>
                    <td className="px-3 py-1.5 text-right text-emerald-700">{formatLKR(d.received)}</td>
                  </tr>
                ))}
              </tbody>
              {r.days.length > 0 && (
                <tfoot className="border-t-2 border-slate-200 font-semibold">
                  <tr>
                    <td className="px-3 py-2">Total</td>
                    <td className="px-3 py-2 text-center">{r.bills}</td>
                    <td className="px-3 py-2 text-right">{formatLKR(r.totalSales)}</td>
                    <td className="px-3 py-2 text-right text-emerald-700">{formatLKR(r.receivedTotal)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>

        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">Bills ({r.list.length})</h3>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-3 py-2">Invoice</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Customer</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2 text-right">Paid</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {r.list.length === 0 && <EmptyRow colSpan={7}>No bills in this period.</EmptyRow>}
              {r.list.map((b) => (
                <tr key={b.id}>
                  <td className="px-3 py-1.5 font-medium whitespace-nowrap text-slate-900">{b.number}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap text-slate-600">{b.date}</td>
                  <td className="px-3 py-1.5 text-slate-700">{b.customer}</td>
                  <td className="px-3 py-1.5 text-xs text-slate-500">{b.kind}</td>
                  <td className="px-3 py-1.5 text-right font-semibold whitespace-nowrap">{formatLKR(b.total)}</td>
                  <td className="px-3 py-1.5 text-right whitespace-nowrap text-emerald-700">{formatLKR(b.paid)}</td>
                  <td className="px-3 py-1.5">
                    <Badge cls={STATUS_CLS[b.status] ?? 'border-slate-200 bg-slate-50 text-slate-600'}>{b.status}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
