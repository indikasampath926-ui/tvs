'use client';

import { useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { calcItemsSubtotal, formatLKR, lineTotal } from '@/lib/format';
import type { LineItem, Part } from '@/lib/types';
import { PartPicker } from './PartPicker';
import { LaborSplit } from './LaborSplit';
import { useLaborStaff } from './useLaborStaff';

const small = 'rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none';

/** Add spare parts (from inventory) and labor lines; edit qty/price; remove. */
export function LineItemsEditor({
  parts,
  items,
  onChange,
  editablePrices = false,
  showStockAfterItems = false,
  partsOnly = false,
}: {
  parts: Part[];
  items: LineItem[];
  onChange: (items: LineItem[]) => void;
  editablePrices?: boolean;
  /** Invoices: the picker's "in stock" drops by the parts already on this form. Off for quotations, which never use stock. */
  showStockAfterItems?: boolean;
  /** Parts Sales: spare parts only, no labour section. */
  partsOnly?: boolean;
}) {
  const [partId, setPartId] = useState<number | null>(null);
  const [partQty, setPartQty] = useState(1);
  // Bumped to reset the labour panel when all labour is removed from the table.
  const [laborKey, setLaborKey] = useState(0);
  const qtyRef = useRef<HTMLInputElement>(null);
  const laborStaff = useLaborStaff();

  // Show stock minus what's already on this form, so the picker's "in stock" drops as parts are added.
  // (The database stock itself is only deducted when the invoice is issued.)
  const pickerParts = useMemo(() => {
    if (!showStockAfterItems) return parts;
    const used = new Map<number, number>();
    for (const i of items) if (i.type === 'part' && i.partId) used.set(i.partId, (used.get(i.partId) ?? 0) + i.qty);
    return used.size ? parts.map((p) => (used.has(p.id) ? { ...p, stock: Math.max(0, p.stock - used.get(p.id)!) } : p)) : parts;
  }, [parts, items, showStockAfterItems]);

  const addPart = () => {
    const part = parts.find((p) => p.id === partId);
    if (!part || partQty < 1) return;
    const existing = items.findIndex((i) => i.type === 'part' && i.partId === part.id);
    if (existing >= 0) {
      // Same part again: bump the quantity instead of adding a duplicate line.
      onChange(items.map((it, i) => (i === existing ? { ...it, qty: it.qty + partQty } : it)));
    } else {
      onChange([...items, { type: 'part', partId: part.id, name: part.name, qty: partQty, unitPrice: part.sellingPrice }]);
    }
    setPartId(null);
    setPartQty(1);
  };

  const laborLines = items.filter((i) => i.type === 'labor');
  const laborGross = laborLines.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const laborDiscount = laborLines.reduce((s, i) => s + (Number(i.discount) || 0), 0);
  const laborTotal = calcItemsSubtotal(laborLines);

  // Keep each line's discount within its (possibly changed) qty × price.
  const update = (idx: number, patch: Partial<LineItem>) =>
    onChange(
      items.map((it, i) => {
        if (i !== idx) return it;
        const next = { ...it, ...patch };
        return { ...next, discount: Math.min(next.discount || 0, next.qty * next.unitPrice) };
      }),
    );

  return (
    <div className="space-y-3">
      <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <span className="block text-xs font-semibold text-slate-700">Add line items</span>
        <div className="flex flex-wrap gap-2 sm:flex-nowrap">
          <PartPicker
            parts={pickerParts}
            value={partId}
            onChange={(p) => {
              setPartId(p?.id ?? null);
              if (p) setTimeout(() => qtyRef.current?.select(), 0);
            }}
            className="min-w-0 flex-1"
          />
          <input
            ref={qtyRef}
            type="number"
            min={1}
            value={partQty}
            onChange={(e) => setPartQty(Math.max(1, Number(e.target.value) || 1))}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addPart())}
            title="Quantity"
            className={`${small} w-16`}
          />
          <button
            type="button"
            onClick={addPart}
            disabled={!partId}
            className="shrink-0 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50"
          >
            + Add Part
          </button>
        </div>
        {/* One total labour charge, divided between mechanics by % (each share goes to their payroll). */}
        {!partsOnly && (
          <LaborSplit
            key={laborKey}
            laborLines={laborLines}
            staff={laborStaff}
            onChange={(lines) => onChange([...items.filter((i) => i.type !== 'labor'), ...lines])}
          />
        )}
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
            <tr>
              <th className="px-3 py-2">Item</th>
              <th className="w-20 px-3 py-2">Qty</th>
              <th className="w-28 px-3 py-2 text-right">Unit Price</th>
              <th className="w-28 px-3 py-2 text-right">Discount (LKR)</th>
              <th className="px-3 py-2 text-right">Amount</th>
              <th className="w-8 px-2 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.length === 0 && (
              <tr>
                <td colSpan={6} className="py-6 text-center text-slate-400">
                  No items yet — add a spare part or labor charge above.
                </td>
              </tr>
            )}
            {items.map((item, i) =>
              item.type === 'labor' ? null : (
              <tr key={i}>
                <td className="px-3 py-2 text-slate-800">
                  <span className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-blue-500`} />
                  {item.name}
                </td>
                <td className="px-3 py-1.5">
                  <input
                    type="number"
                    min={1}
                    value={item.qty}
                    onChange={(e) => update(i, { qty: Math.max(1, Number(e.target.value) || 1) })}
                    className={`${small} w-16`}
                  />
                </td>
                <td className="px-3 py-1.5 text-right">
                  {editablePrices ? (
                    <input
                      type="number"
                      min={0}
                      value={item.unitPrice}
                      onChange={(e) => update(i, { unitPrice: Math.max(0, Number(e.target.value) || 0) })}
                      className={`${small} w-24 text-right`}
                    />
                  ) : (
                    formatLKR(item.unitPrice)
                  )}
                </td>
                <td className="px-3 py-1.5 text-right">
                  <input
                    type="number"
                    min={0}
                    max={item.qty * item.unitPrice}
                    value={item.discount || ''}
                    placeholder="0"
                    onChange={(e) => update(i, { discount: Math.min(item.qty * item.unitPrice, Math.max(0, Number(e.target.value) || 0)) })}
                    title="Discount on this line"
                    className={`${small} w-24 text-right`}
                  />
                </td>
                <td className="px-3 py-2 text-right font-medium whitespace-nowrap">
                  {formatLKR(lineTotal(item))}
                  {!!item.discount && <div className="text-[10px] font-normal text-slate-400 line-through">{formatLKR(item.qty * item.unitPrice)}</div>}
                </td>
                <td className="px-2 py-2 text-right">
                  <button type="button" onClick={() => onChange(items.filter((_, x) => x !== i))} className="text-rose-500 hover:text-rose-700">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
              ),
            )}

            {/* All labour as one line (as on the bill); each mechanic's share is kept separately for payroll. */}
            {laborLines.length > 0 && (
              <tr className="bg-emerald-50/40">
                <td className="px-3 py-2 text-slate-800">
                  <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Labour Charges
                </td>
                <td className="px-3 py-2 text-slate-400">1</td>
                <td className="px-3 py-2 text-right text-slate-500">{formatLKR(laborGross)}</td>
                <td className="px-3 py-2 text-right text-rose-600">{laborDiscount ? `- ${formatLKR(laborDiscount)}` : ''}</td>
                <td className="px-3 py-2 text-right font-semibold whitespace-nowrap text-emerald-700">{formatLKR(laborTotal)}</td>
                <td className="px-2 py-2 text-right">
                  <button
                    type="button"
                    title="Remove all labour"
                    onClick={() => {
                      onChange(items.filter((it) => it.type !== 'labor'));
                      setLaborKey((k) => k + 1);
                    }}
                    className="text-rose-500 hover:text-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            )}
          </tbody>
          {items.length > 0 && (
            <tfoot className="border-t border-slate-200 bg-slate-50">
              <tr>
                <td colSpan={4} className="px-3 py-2 text-right font-semibold text-slate-600">
                  Subtotal
                </td>
                <td className="px-3 py-2 text-right font-bold whitespace-nowrap text-slate-900">{formatLKR(calcItemsSubtotal(items))}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
