'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Printer, ScanBarcode, Trash2, XCircle } from 'lucide-react';
import { PartPicker } from '@/components/PartPicker';
import { useBusiness } from '@/components/BusinessProfile';
import { EmptyRow, btn, cardCls, inputCls, labelCls, theadRowCls } from '@/components/ui';
import { barcodeProblem } from '@/lib/barcode';
import { DEFAULT_LABEL_OPTIONS, LABEL_LAYOUTS, LABEL_QUEUE_KEY, labelCss, labelHtml, layoutFor, printLabels, type LabelOptions } from '@/lib/barcode-labels';
import { formatLKR } from '@/lib/format';
import type { Part } from '@/lib/types';

const OPTIONS_KEY = 'motocare.label-options';

/** Spare Parts → Barcode Labels: pick parts, set copies, print Code 128 labels of their SKU; scan a label to check it. */
export function BarcodeLabelsView({ parts }: { parts: Part[] }) {
  const business = useBusiness();
  const [queue, setQueue] = useState<{ id: number; copies: number }[]>([]);
  const [opts, setOpts] = useState<LabelOptions>(DEFAULT_LABEL_OPTIONS);
  const [scan, setScan] = useState('');
  const [scanned, setScanned] = useState<{ part: Part | null; code: string } | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const byId = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  const bySku = useMemo(() => new Map(parts.map((p) => [p.sku.trim().toLowerCase(), p])), [parts]);

  // Parts sent from Retail Stock ("Print labels"), and the label settings used last time.
  useEffect(() => {
    try {
      const sent = sessionStorage.getItem(LABEL_QUEUE_KEY);
      if (sent) {
        sessionStorage.removeItem(LABEL_QUEUE_KEY);
        const list = JSON.parse(sent) as { id: number; copies: number }[];
        if (Array.isArray(list)) setQueue(list.filter((x) => Number.isInteger(x.id)).map((x) => ({ id: x.id, copies: Math.max(1, Math.floor(x.copies) || 1) })));
      }
      const saved = localStorage.getItem(OPTIONS_KEY);
      if (saved) setOpts({ ...DEFAULT_LABEL_OPTIONS, ...JSON.parse(saved), skip: 0 });
    } catch {
      /* storage unavailable: start empty */
    }
  }, []);
  const setOpt = (patch: Partial<LabelOptions>) =>
    setOpts((o) => {
      const next = { ...o, ...patch };
      try {
        localStorage.setItem(OPTIONS_KEY, JSON.stringify({ ...next, skip: 0 }));
      } catch {
        /* ignore */
      }
      return next;
    });

  const rows = queue.map((q) => ({ ...q, part: byId.get(q.id) })).filter((r): r is { id: number; copies: number; part: Part } => !!r.part);
  const total = rows.reduce((t, r) => t + r.copies, 0);
  const layout = layoutFor(opts.layout);
  const perSheet = layout.sheet ? layout.sheet.cols * layout.sheet.rows : 0;
  const sheets = perSheet ? Math.ceil((total + Math.min(opts.skip, perSheet - 1)) / perSheet) : 0;
  const unprintable = rows.filter((r) => barcodeProblem(r.part.sku));

  const add = (p: Part, copies = 1) =>
    setQueue((q) => (q.some((x) => x.id === p.id) ? q.map((x) => (x.id === p.id ? { ...x, copies: x.copies + copies } : x)) : [...q, { id: p.id, copies }]));
  const setCopies = (id: number, copies: number) => setQueue((q) => q.map((x) => (x.id === id ? { ...x, copies: Math.max(1, Math.min(999, Math.floor(copies) || 1)) } : x)));

  const onScan = () => {
    const code = scan.trim();
    if (!code) return;
    const part = bySku.get(code.toLowerCase()) ?? null;
    setScanned({ part, code });
    if (part) add(part);
    setScan('');
  };

  const preview = rows[0]?.part ?? { sku: 'N6225330', name: 'ADAPTOR BRKT', sellingPrice: 200 };

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <div className={`${cardCls} grid gap-3 p-4 sm:grid-cols-2`}>
          <div>
            <label className={labelCls}>Scan a label (or type an SKU and press Enter)</label>
            <div className="relative">
              <ScanBarcode className="absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={scanRef}
                value={scan}
                onChange={(e) => setScan(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  onScan();
                }}
                autoFocus
                autoComplete="off"
                placeholder="Scan barcode…"
                className={`${inputCls} pl-9 font-mono`}
              />
            </div>
          </div>
          <div>
            <label className={labelCls}>Or search a part to add</label>
            <PartPicker parts={parts} value={null} onChange={(p) => p && add(p)} />
          </div>
          {scanned && (
            <div
              className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm sm:col-span-2 ${
                scanned.part ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {scanned.part ? (
                <>
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <div className="min-w-0">
                    <div className="font-semibold">{scanned.part.name}</div>
                    <div className="text-xs">
                      <span className="font-mono">{scanned.part.sku}</span> · {scanned.part.category} · {formatLKR(scanned.part.sellingPrice)} · {scanned.part.stock} in stock
                      <span className="text-emerald-700"> — added to the print list</span>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span>
                    No part has the SKU <span className="font-mono font-semibold">{scanned.code}</span>.
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        <div className={`${cardCls} overflow-hidden`}>
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2.5 text-xs text-slate-600">
            <strong className="text-sm text-slate-900">Print list</strong>
            <span>
              {rows.length} part{rows.length === 1 ? '' : 's'} · {total} label{total === 1 ? '' : 's'}
            </span>
            {rows.length > 0 && (
              <span className="ml-auto flex gap-2">
                <button
                  type="button"
                  onClick={() => setQueue((q) => q.map((x) => ({ ...x, copies: Math.max(1, byId.get(x.id)?.stock ?? 1) })))}
                  className={btn('secondary', 'sm')}
                  title="One label for every unit in stock"
                >
                  Copies = stock
                </button>
                <button type="button" onClick={() => setQueue([])} className={btn('secondary', 'sm')}>
                  Clear
                </button>
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className={theadRowCls}>
                  <th className="px-4 py-2.5">Part</th>
                  <th className="px-4 py-2.5 text-right">Price</th>
                  <th className="px-4 py-2.5 text-right">In Stock</th>
                  <th className="w-28 px-4 py-2.5 text-right">Labels</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.length === 0 && (
                  <EmptyRow colSpan={5}>Scan or search parts above, or tick parts in Retail Stock and press Print labels.</EmptyRow>
                )}
                {rows.map(({ id, copies, part }) => {
                  const bad = barcodeProblem(part.sku);
                  return (
                    <tr key={id}>
                      <td className="px-4 py-2">
                        <div className="font-medium text-slate-900">{part.name}</div>
                        <div className="font-mono text-xs text-slate-500">{part.sku}</div>
                        {bad && <div className="text-xs text-rose-600">{bad} Change the SKU in Retail Stock.</div>}
                      </td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">{formatLKR(part.sellingPrice)}</td>
                      <td className="px-4 py-2 text-right">{part.stock}</td>
                      <td className="px-4 py-2 text-right">
                        <input
                          type="number"
                          min={1}
                          max={999}
                          value={copies}
                          onChange={(e) => setCopies(id, Number(e.target.value))}
                          className={`${inputCls} w-20 py-1 text-right`}
                          aria-label={`Labels for ${part.name}`}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <button
                          type="button"
                          onClick={() => setQueue((q) => q.filter((x) => x.id !== id))}
                          className={`${btn('secondary', 'sm')} text-rose-600 hover:bg-rose-50`}
                          title="Remove"
                          aria-label={`Remove ${part.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className={`${cardCls} h-fit space-y-3 p-4`}>
        <strong className="block text-sm text-slate-900">Label settings</strong>
        <div>
          <label className={labelCls}>Label size</label>
          <select value={opts.layout} onChange={(e) => setOpt({ layout: e.target.value, skip: 0 })} className={inputCls}>
            {LABEL_LAYOUTS.map((l) => (
              <option key={l.key} value={l.key}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs font-medium text-slate-700">
          {(
            [
              ['showShop', 'Shop name'],
              ['showName', 'Part name'],
              ['showPrice', 'Price'],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="flex items-center gap-1.5">
              <input type="checkbox" checked={opts[k]} onChange={(e) => setOpt({ [k]: e.target.checked })} className="rounded" />
              {label}
            </label>
          ))}
        </div>
        {layout.sheet && (
          <div>
            <label className={labelCls}>Labels already used on the first sheet</label>
            <input
              type="number"
              min={0}
              max={perSheet - 1}
              value={opts.skip}
              onChange={(e) => setOpt({ skip: Math.max(0, Math.min(perSheet - 1, Math.floor(Number(e.target.value)) || 0)) })}
              className={`${inputCls} w-24`}
            />
          </div>
        )}

        <div>
          <span className={labelCls}>Preview</span>
          <style>{labelCss(layout)}</style>
          <div className="flex justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3">
            <div style={{ zoom: layout.w < 45 ? 1.9 : 1.5 }} className="shadow-sm ring-1 ring-slate-200">
              <div
                className="lbl"
                dangerouslySetInnerHTML={{ __html: labelHtml({ sku: preview.sku, name: preview.name, price: preview.sellingPrice }, opts, business.shortName || business.name) }}
              />
            </div>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            The barcode holds the part&apos;s SKU (Code 128). Scan it in New Sale, invoices, job cards or supplier bills to add the part.
          </p>
        </div>

        {unprintable.length > 0 && (
          <p className="text-xs text-rose-600">
            {unprintable.length} part{unprintable.length === 1 ? '' : 's'} can&apos;t get a barcode (see the list) — their labels print without one.
          </p>
        )}
        <button
          type="button"
          disabled={total === 0}
          onClick={() =>
            printLabels(
              rows.map((r) => ({ sku: r.part.sku, name: r.part.name, price: r.part.sellingPrice, copies: r.copies })),
              opts,
              business.shortName || business.name,
            )
          }
          className={`${btn('primary')} w-full justify-center`}
        >
          <Printer className="h-4 w-4" /> Print {total} label{total === 1 ? '' : 's'}
          {sheets > 0 && ` (${sheets} sheet${sheets === 1 ? '' : 's'})`}
        </button>
        <p className="text-[11px] text-slate-500">
          In the print dialog choose your label printer, set margins to <strong>None</strong> and scale to <strong>100%</strong>.
        </p>
      </div>
    </div>
  );
}
