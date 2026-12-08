'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import { FileDown, Loader2, Search } from 'lucide-react';
import { getSoldPartsReport } from '@/actions/billing';
import { btn, cardCls, inputCls, theadRowCls } from '@/components/ui';
import { formatLKR, isoDate } from '@/lib/format';
import type { SoldPartRow } from '@/lib/data';

type Range = 'today' | 'yesterday' | 'week' | 'month' | 'custom';
type Source = 'all' | 'counter' | 'job';

const filterCls = 'rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none';
const SOURCE_LABEL: Record<Source, string> = { all: 'Parts Sales + Job Cards', counter: 'Parts Sales only', job: 'Job Cards only' };

function rangeDates(range: Range, from: string, to: string): [string, string] {
  const today = isoDate();
  if (range === 'today') return [today, today];
  if (range === 'yesterday') return [isoDate(-1), isoDate(-1)];
  if (range === 'week') return [isoDate(-6), today];
  if (range === 'month') return [`${today.slice(0, 7)}-01`, today];
  return [from || today, to || today];
}

/** Quantity of each part sold in a period (counter sales and job cards), for stock taking — with a PDF download. */
export function SoldPartsReport({ shopName }: { shopName?: string }) {
  const [range, setRange] = useState<Range>('today');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [source, setSource] = useState<Source>('all');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<SoldPartRow[]>([]);
  const [error, setError] = useState('');
  const [loading, startLoading] = useTransition();
  const [pdfBusy, setPdfBusy] = useState(false);
  const [start, end] = rangeDates(range, from, to);

  useEffect(() => {
    if (range === 'custom' && (!from || !to)) return;
    startLoading(async () => {
      const res = await getSoldPartsReport(start, end);
      if (res.ok) {
        setRows(res.rows);
        setError('');
      } else setError(res.error);
    });
  }, [start, end, range, from, to]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows
      .map((r) => ({
        ...r,
        qty: source === 'counter' ? r.counterQty : source === 'job' ? r.jobQty : r.counterQty + r.jobQty,
        value: source === 'counter' ? r.counterAmount : source === 'job' ? r.amount - r.counterAmount : r.amount,
      }))
      .filter((r) => r.qty > 0 && (!s || r.name.toLowerCase().includes(s) || r.sku.toLowerCase().includes(s) || r.category.toLowerCase().includes(s)));
  }, [rows, source, q]);
  const totals = useMemo(
    () => ({
      counter: shown.reduce((t, r) => t + r.counterQty, 0),
      job: shown.reduce((t, r) => t + r.jobQty, 0),
      qty: shown.reduce((t, r) => t + r.qty, 0),
      amount: shown.reduce((t, r) => t + r.value, 0),
    }),
    [shown],
  );
  const periodLabel = start === end ? start : `${start} to ${end}`;

  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
      const W = doc.internal.pageSize.getWidth();
      const H = doc.internal.pageSize.getHeight();
      const M = 12;
      // Columns: #, Part (wraps), SKU, Counter, Job, Total, Stock now, Counted (blank, for writing in)
      const cols = [
        { key: '#', w: 8, align: 'left' as const },
        { key: 'Part', w: 62, align: 'left' as const },
        { key: 'SKU', w: 34, align: 'left' as const },
        { key: 'Parts Sale', w: 18, align: 'right' as const },
        { key: 'Job Card', w: 16, align: 'right' as const },
        { key: 'Total Sold', w: 16, align: 'right' as const },
        { key: 'Stock Now', w: 16, align: 'right' as const },
        { key: 'Counted', w: W - 2 * M - 170, align: 'left' as const },
      ];
      let y = M;
      const header = () => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(14);
        doc.text(shopName ? `${shopName} — Sold Parts` : 'Sold Parts', M, y + 5);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.text(`Period: ${periodLabel}   ·   ${SOURCE_LABEL[source]}${q.trim() ? `   ·   Search: "${q.trim()}"` : ''}`, M, y + 11);
        doc.text(`Printed ${new Date().toLocaleString('en-GB')}`, W - M, y + 11, { align: 'right' });
        y += 16;
        doc.setFillColor(241, 245, 249);
        doc.rect(M, y, W - 2 * M, 7, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        let x = M;
        for (const c of cols) {
          doc.text(c.key, c.align === 'right' ? x + c.w - 1.5 : x + 1.5, y + 4.8, { align: c.align });
          x += c.w;
        }
        y += 7;
        doc.setFont('helvetica', 'normal');
      };
      header();
      shown.forEach((r, i) => {
        const nameLines = doc.splitTextToSize(r.name, cols[1].w - 3) as string[];
        const rowH = Math.max(6.5, nameLines.length * 3.6 + 2.9);
        if (y + rowH > H - M - 12) {
          doc.addPage();
          y = M;
          header();
        }
        const cells = [String(i + 1), nameLines, r.sku, String(r.counterQty), String(r.jobQty), String(r.qty), r.stock == null ? '-' : String(r.stock), ''];
        let x = M;
        doc.setFontSize(8);
        cells.forEach((v, ci) => {
          const c = cols[ci];
          if (ci === 5) doc.setFont('helvetica', 'bold');
          doc.text(v, c.align === 'right' ? x + c.w - 1.5 : x + 1.5, y + 4.3, { align: c.align });
          if (ci === 5) doc.setFont('helvetica', 'normal');
          x += c.w;
        });
        // Box to write the physical count in.
        doc.setDrawColor(203, 213, 225);
        doc.rect(x - cols[7].w + 1.5, y + 1, cols[7].w - 3, rowH - 2);
        y += rowH;
        doc.line(M, y, W - M, y);
      });
      if (shown.length === 0) {
        doc.setFontSize(10);
        doc.text('No parts were sold in this period.', M, y + 8);
        y += 12;
      } else {
        if (y + 10 > H - M) {
          doc.addPage();
          y = M;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.text(`Total: ${shown.length} parts`, M + 1.5, y + 5.5);
        const xs = cols.slice(0, 3).reduce((s, c) => s + c.w, M);
        doc.text(String(totals.counter), xs + cols[3].w - 1.5, y + 5.5, { align: 'right' });
        doc.text(String(totals.job), xs + cols[3].w + cols[4].w - 1.5, y + 5.5, { align: 'right' });
        doc.text(String(totals.qty), xs + cols[3].w + cols[4].w + cols[5].w - 1.5, y + 5.5, { align: 'right' });
        doc.setFont('helvetica', 'normal');
        doc.text(`Sales value of these parts: ${formatLKR(totals.amount)}`, W - M, y + 11, { align: 'right' });
      }
      const pages = doc.getNumberOfPages();
      for (let p = 1; p <= pages; p++) {
        doc.setPage(p);
        doc.setFontSize(8);
        doc.setTextColor(100);
        doc.text(`Page ${p} of ${pages}`, W - M, H - 6, { align: 'right' });
        doc.text('Counted by: ____________________   Checked by: ____________________', M, H - 6);
        doc.setTextColor(0);
      }
      doc.save(`sold-parts_${start === end ? start : `${start}_to_${end}`}.pdf`);
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <>
      <div className={`${cardCls} space-y-3 p-4`}>
        <div className="flex flex-wrap items-center gap-3">
          <select value={range} onChange={(e) => setRange(e.target.value as Range)} className={filterCls} title="Period">
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="week">Last 7 days</option>
            <option value="month">This month</option>
            <option value="custom">Pick dates…</option>
          </select>
          {range === 'custom' && (
            <>
              <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={filterCls} title="From" />
              <span className="text-xs text-slate-400">to</span>
              <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={filterCls} title="To" />
            </>
          )}
          <select value={source} onChange={(e) => setSource(e.target.value as Source)} className={filterCls} title="Include">
            <option value="all">Parts Sales + Job Cards</option>
            <option value="counter">Parts Sales only</option>
            <option value="job">Job Cards only</option>
          </select>
          <div className="relative w-full sm:w-56">
            <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Part, SKU, category…" className={`${inputCls} w-full py-1.5 pl-8 text-xs`} />
          </div>
          {loading && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
          <button type="button" onClick={downloadPdf} disabled={pdfBusy || loading} className={`${btn('primary')} sm:ml-auto`}>
            <FileDown className="h-4 w-4" /> {pdfBusy ? 'Preparing…' : 'Download PDF'}
          </button>
        </div>
        <p className="text-xs text-slate-500">
          {periodLabel} · <b className="text-slate-800">{shown.length}</b> parts · <b className="text-slate-800">{totals.qty}</b> pcs sold
          {source === 'all' && (
            <>
              {' '}
              ({totals.counter} over the counter, {totals.job} on job cards)
            </>
          )}{' '}
          · value <b className="text-slate-800">{formatLKR(totals.amount)}</b>. The PDF has a blank <b>Counted</b> column for the stock check.
        </p>
        {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">Part</th>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3 text-right">Parts Sale</th>
                <th className="px-4 py-3 text-right">Job Card</th>
                <th className="px-4 py-3 text-right">Total Sold</th>
                <th className="px-4 py-3 text-right">Value</th>
                <th className="px-4 py-3 text-right">Stock Now</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {shown.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-xs text-slate-400">
                    {loading ? 'Loading…' : 'No parts were sold in this period.'}
                  </td>
                </tr>
              )}
              {shown.map((r, i) => (
                <tr key={`${r.partId}-${r.name}`} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 text-xs text-slate-400">{i + 1}</td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-900">{r.name}</div>
                    {r.category && <div className="text-[11px] text-slate-400">{r.category}</div>}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{r.sku || '—'}</td>
                  <td className={`px-4 py-2.5 text-right ${source === 'job' ? 'text-slate-300' : 'text-slate-700'}`}>{r.counterQty}</td>
                  <td className={`px-4 py-2.5 text-right ${source === 'counter' ? 'text-slate-300' : 'text-slate-700'}`}>{r.jobQty}</td>
                  <td className="px-4 py-2.5 text-right font-bold text-slate-900">{r.qty}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap text-slate-700">{formatLKR(r.value)}</td>
                  <td className={`px-4 py-2.5 text-right font-medium ${r.stock != null && r.stock <= 0 ? 'text-rose-600' : 'text-slate-700'}`}>
                    {r.stock ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            {shown.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 text-sm font-semibold">
                  <td className="px-4 py-2.5" colSpan={3}>
                    Total
                  </td>
                  <td className="px-4 py-2.5 text-right">{totals.counter}</td>
                  <td className="px-4 py-2.5 text-right">{totals.job}</td>
                  <td className="px-4 py-2.5 text-right">{totals.qty}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatLKR(totals.amount)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </>
  );
}
