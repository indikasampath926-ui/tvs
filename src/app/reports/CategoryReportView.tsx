'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Printer } from 'lucide-react';
import { EmptyRow, btn, cardCls, inputCls, theadRowCls } from '@/components/ui';
import { useBusiness } from '@/components/BusinessProfile';
import { formatLKR, isoDate } from '@/lib/format';
import { printDocument } from '@/lib/print';
import type { CategoryReport } from '@/lib/reports';
import { presets } from './ReportsView';

/** Any category-wise report: summary per category, then the details — optionally for one category only. */
export function CategoryReportView({ report: r }: { report: CategoryReport }) {
  const biz = useBusiness();
  const router = useRouter();
  const [group, setGroup] = useState('');
  const go = (from: string, to: string) => router.push(`/reports?type=${r.kind}&from=${from}&to=${to}`);

  const groups = group ? r.groups.filter((g) => g.name === group) : r.groups;
  const rows = group ? r.rows.filter((x) => x.group === group) : r.rows;
  const total = (k: 'count' | 'qty' | 'amount' | 'amount2') => groups.reduce((s, g) => s + g[k], 0);
  const hasDate = rows.some((x) => x.date);
  const hasRef = rows.some((x) => x.ref);

  return (
    <>
      <div className={`${cardCls} no-print flex flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center`}>
        <div className="flex flex-wrap items-center gap-2">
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
          <select value={group} onChange={(e) => setGroup(e.target.value)} className={`${inputCls} w-auto py-1.5 text-xs`}>
            <option value="">All — every {r.groupLabel.toLowerCase()}</option>
            {r.groups.map((g) => (
              <option key={g.name} value={g.name}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
        <button onClick={() => printDocument('A4')} className={btn('primary', 'sm')}>
          <Printer className="h-3.5 w-3.5" /> Print Report
        </button>
      </div>

      <div id="printable-area" className={`${cardCls} space-y-5 p-5`}>
        <div className="border-b border-slate-200 pb-3">
          <h2 className="text-base font-bold text-slate-900">
            {biz.name} — {r.title}
            {group && <span className="text-blue-700"> — {group}</span>}
          </h2>
          <p className="text-xs text-slate-500">
            {r.from === r.to ? r.from : `${r.from} to ${r.to}`} • printed {isoDate()}
          </p>
        </div>

        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">Summary by {r.groupLabel}</h3>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-3 py-2">{r.groupLabel}</th>
                <th className="px-3 py-2 text-center">Entries</th>
                {r.qtyLabel && <th className="px-3 py-2 text-center">{r.qtyLabel}</th>}
                <th className="px-3 py-2 text-right">{r.amountLabel}</th>
                {r.amount2Label && <th className="px-3 py-2 text-right">{r.amount2Label}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {groups.length === 0 && <EmptyRow colSpan={5}>Nothing in this period.</EmptyRow>}
              {groups.map((g) => (
                <tr key={g.name} className="cursor-pointer hover:bg-blue-50/50" onClick={() => setGroup(group === g.name ? '' : g.name)} title="Show only this one">
                  <td className="px-3 py-1.5 font-medium text-slate-900">{g.name}</td>
                  <td className="px-3 py-1.5 text-center text-slate-600">{g.count}</td>
                  {r.qtyLabel && <td className="px-3 py-1.5 text-center">{g.qty}</td>}
                  <td className="px-3 py-1.5 text-right font-semibold">{formatLKR(g.amount)}</td>
                  {r.amount2Label && <td className="px-3 py-1.5 text-right text-slate-600">{formatLKR(g.amount2)}</td>}
                </tr>
              ))}
            </tbody>
            {groups.length > 0 && (
              <tfoot className="border-t-2 border-slate-200 font-semibold">
                <tr>
                  <td className="px-3 py-2">Total</td>
                  <td className="px-3 py-2 text-center">{total('count')}</td>
                  {r.qtyLabel && <td className="px-3 py-2 text-center">{total('qty')}</td>}
                  <td className="px-3 py-2 text-right">{formatLKR(total('amount'))}</td>
                  {r.amount2Label && <td className="px-3 py-2 text-right">{formatLKR(total('amount2'))}</td>}
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">
            Details{group ? ` — ${group}` : ''} ({rows.length})
          </h3>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={theadRowCls}>
                {hasDate && <th className="px-3 py-2">Date</th>}
                {!group && <th className="px-3 py-2">{r.groupLabel}</th>}
                <th className="px-3 py-2">Description</th>
                {hasRef && <th className="px-3 py-2">Ref</th>}
                {r.qtyLabel && <th className="px-3 py-2 text-center">{r.qtyLabel}</th>}
                <th className="px-3 py-2 text-right">{r.amountLabel}</th>
                {r.amount2Label && <th className="px-3 py-2 text-right">{r.amount2Label}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 && <EmptyRow colSpan={7}>Nothing in this period.</EmptyRow>}
              {rows.map((x, i) => (
                <tr key={i}>
                  {hasDate && <td className="px-3 py-1.5 whitespace-nowrap text-slate-600">{x.date}</td>}
                  {!group && <td className="px-3 py-1.5 text-xs text-slate-500">{x.group}</td>}
                  <td className="px-3 py-1.5 text-slate-800">{x.label}</td>
                  {hasRef && <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500">{x.ref ?? ''}</td>}
                  {r.qtyLabel && <td className="px-3 py-1.5 text-center">{x.qty}</td>}
                  <td className="px-3 py-1.5 text-right font-semibold whitespace-nowrap">{x.amount ? formatLKR(x.amount) : ''}</td>
                  {r.amount2Label && <td className="px-3 py-1.5 text-right whitespace-nowrap text-slate-600">{x.amount2 ? formatLKR(x.amount2) : ''}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
