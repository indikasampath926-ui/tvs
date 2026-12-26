'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, Download, History, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import { addPart, deletePart, deleteParts, updatePart, type PartInput } from '@/actions/inventory';
import { useToast } from '@/components/Toast';
import { useCan } from '@/components/Permissions';
import { InfoTip } from '@/components/InfoTip';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, formToObject, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { downloadCsv } from '@/lib/csv';
import { formatLKR, isoDate } from '@/lib/format';
import { IMPORT_COLUMNS } from '@/lib/inventory-import';
import { PART_CATEGORIES, WARRANTY_SUGGESTIONS, type Part } from '@/lib/types';
import { ImportPartsModal } from './ImportPartsModal';
import { PriceListHistoryModal } from './PriceListHistoryModal';

/** A part is on the warranty side when its Warranty is set and is not "No warranty". */
/** Rows per page; 0 = all. A long catalogue (13,000+ parts) is paged so the screen stays quick — every part is still reachable. */
const PAGE_SIZES = [100, 500, 1000, 0] as const;

const hasWarranty = (p: Part) => !!p.warranty?.trim() && !/^no\b/i.test(p.warranty.trim());

export function InventoryView({ parts, isAdmin = false, canImport = true }: { parts: Part[]; isAdmin?: boolean; canImport?: boolean }) {
  const [q, setQ] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [editing, setEditing] = useState<Part | 'new' | null>(null);
  const [pageSize, setPageSize] = useState<number>(500);
  const [page, setPage] = useState(1);
  // Typing stays smooth on a big catalogue: the list filters a moment behind the search box.
  const query = useDeferredValue(q);
  const [importOpen, setImportOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const can = useCan();
  const { pending: deleting, run } = useAction();
  const canDelete = can('inventory', 'delete');
  const toast = useToast();
  const router = useRouter();
  // Ticked rows (part ids) for "Delete selected"; parts that no longer exist drop out by themselves.
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [bulkPending, startBulk] = useTransition();
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);
  // Two sides of the stock: parts that carry a warranty and parts that don't.
  const [side, setSide] = useState<'all' | 'warranty' | 'none'>('all');
  const warrantyCount = parts.filter(hasWarranty).length;
  const sideParts = useMemo(() => (side === 'all' ? parts : parts.filter((p) => hasWarranty(p) === (side === 'warranty'))), [parts, side]);

  const filtered = useMemo(() => {
    const s = query.trim().toLowerCase();
    return sideParts.filter((p) => (!lowOnly || p.stock <= p.minStock) && (!s || [p.name, p.sku, p.category].some((v) => v.toLowerCase().includes(s))));
  }, [sideParts, query, lowOnly]);
  const pageCount = pageSize ? Math.max(1, Math.ceil(filtered.length / pageSize)) : 1;
  const current = Math.min(page, pageCount);
  const shown = pageSize ? filtered.slice((current - 1) * pageSize, current * pageSize) : filtered;
  const firstShown = filtered.length ? (pageSize ? (current - 1) * pageSize + 1 : 1) : 0;

  const partIds = useMemo(() => new Set(parts.map((p) => p.id)), [parts]);
  const selected = useMemo(() => [...picked].filter((id) => partIds.has(id)), [picked, partIds]);
  const selectedSet = new Set(selected);
  const pageAll = shown.length > 0 && shown.every((p) => selectedSet.has(p.id));
  const pageSome = shown.some((p) => selectedSet.has(p.id));
  const allFiltered = filtered.length > 0 && filtered.every((p) => selectedSet.has(p.id));
  const headerBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (headerBox.current) headerBox.current.indeterminate = pageSome && !pageAll;
  }, [pageSome, pageAll]);
  const toggleOne = (id: number) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const togglePage = () =>
    setPicked((s) => {
      const next = new Set(s);
      for (const p of shown) {
        if (pageAll) next.delete(p.id);
        else next.add(p.id);
      }
      return next;
    });

  /** Delete the ticked parts after one confirmation (sent 1,000 at a time). */
  const deleteSelected = () => {
    const ids = selected;
    if (!ids.length) return;
    const inStock = parts.filter((p) => selectedSet.has(p.id) && p.stock > 0).length;
    const sample = parts
      .filter((p) => selectedSet.has(p.id))
      .slice(0, 5)
      .map((p) => `• ${p.name} (${p.sku})`)
      .join('\n');
    if (
      !confirm(
        `Delete ${ids.length.toLocaleString()} selected part${ids.length === 1 ? '' : 's'}?\n\n${sample}${ids.length > 5 ? `\n… and ${(ids.length - 5).toLocaleString()} more` : ''}${
          inStock ? `\n\n${inStock.toLocaleString()} of them still have stock.` : ''
        }\n\nParts on open job cards are kept. Past invoices, job cards and supplier bills keep their lines. This cannot be undone.`,
      )
    )
      return;
    startBulk(async () => {
      const messages: string[] = [];
      try {
        for (let i = 0; i < ids.length; i += 1000) {
          if (ids.length > 1000) setBulkProgress(`${Math.min(i + 1000, ids.length).toLocaleString()} / ${ids.length.toLocaleString()}`);
          const res = await deleteParts(ids.slice(i, i + 1000));
          if (!res.ok) {
            toast(messages.length ? `${messages.join(' ')} Then: ${res.error}` : res.error, 'error');
            router.refresh();
            return;
          }
          messages.push(res.message);
        }
        toast(messages.join(' '));
        setPicked(new Set());
        router.refresh();
      } catch {
        toast('Request failed. Is the server running?', 'error');
      } finally {
        setBulkProgress(null);
      }
    });
  };

  const stockValue = sideParts.reduce((s, p) => s + p.costPrice * p.stock, 0);
  const lowCount = sideParts.filter((p) => p.stock <= p.minStock).length;
  const sides = [
    { key: 'all', label: 'All Parts', count: parts.length },
    { key: 'warranty', label: 'Warranty Parts', count: warrantyCount },
    { key: 'none', label: 'Non-Warranty Parts', count: parts.length - warrantyCount },
  ] as const;

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {sides.map((t) => (
          <button
            key={t.key}
            onClick={() => {
              setSide(t.key);
              setPage(1);
            }}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${side === t.key ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'}`}
          >
            {t.key === 'warranty' && '🛡 '}
            {t.label} ({t.count})
          </button>
        ))}
      </div>
      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center`}>
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative max-w-md min-w-60 flex-1">
            <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search spare parts by SKU, name, or category…"
              className={`${inputCls} pl-9`}
            />
          </div>
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <input
              type="checkbox"
              checked={lowOnly}
              onChange={(e) => {
                setLowOnly(e.target.checked);
                setPage(1);
              }}
              className="rounded"
            />
            Low stock only ({lowCount})
          </label>
          <span className="text-xs text-slate-500">
            Stock value at cost: <strong className="text-slate-800">{formatLKR(stockValue)}</strong>
          </span>
        </div>
        <div className="flex flex-wrap gap-2 self-start lg:self-auto">
          <button
            onClick={() =>
              downloadCsv(`inventory${side === 'warranty' ? '-warranty' : side === 'none' ? '-non-warranty' : ''}-${isoDate()}.csv`, [
                IMPORT_COLUMNS.map((c) => c.label),
                ...sideParts.map((p) => [p.sku, p.name, p.category, p.costPrice, p.sellingPrice, p.stock, p.minStock, p.warranty ?? '']),
              ])
            }
            className={btn('secondary')}
            title="Download current inventory as CSV (same columns as the import)"
          >
            <Download className="h-4 w-4" /> Export
          </button>
          <button onClick={() => setHistoryOpen(true)} className={btn('secondary')} title="Earlier price list updates and imports">
            <History className="h-4 w-4" /> Price list updates
          </button>
          <button onClick={() => setImportOpen(true)} className={btn('secondary')}>
            <Upload className="h-4 w-4" /> Import CSV / Excel
          </button>
          <button onClick={() => setEditing('new')} className={btn('primary')}>
            <Plus className="h-4 w-4" /> Add New Part / Oil
          </button>
        </div>
      </div>
      <ImportPartsModal open={importOpen} onClose={() => setImportOpen(false)} parts={parts} />
      <PriceListHistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} isAdmin={isAdmin} />

      <div className={`${cardCls} overflow-hidden`}>
        {canDelete && selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 border-b border-blue-100 bg-blue-50/70 px-4 py-2.5 text-xs text-slate-700">
            <strong className="text-slate-900">
              {selected.length.toLocaleString()} part{selected.length === 1 ? '' : 's'} selected
            </strong>
            {!allFiltered && filtered.length > shown.length && (
              <button type="button" onClick={() => setPicked(new Set(filtered.map((p) => p.id)))} className="font-semibold text-blue-700 hover:underline">
                Select all {filtered.length.toLocaleString()} matching parts
              </button>
            )}
            <button type="button" onClick={() => setPicked(new Set())} className="font-semibold text-slate-500 hover:underline">
              Clear selection
            </button>
            <button
              type="button"
              disabled={bulkPending}
              onClick={deleteSelected}
              className={`${btn('secondary', 'sm')} ml-auto text-rose-600 hover:bg-rose-50 hover:text-rose-700`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {bulkPending ? `Deleting…${bulkProgress ? ` ${bulkProgress}` : ''}` : `Delete selected (${selected.length.toLocaleString()})`}
            </button>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                {canDelete && (
                  <th className="w-10 py-3 pr-1 pl-4">
                    <input
                      ref={headerBox}
                      type="checkbox"
                      checked={pageAll}
                      onChange={togglePage}
                      disabled={shown.length === 0}
                      className="rounded"
                      title="Select all on this page"
                      aria-label="Select all parts on this page"
                    />
                  </th>
                )}
                <th className="px-4 py-3">SKU & Part Name</th>
                <th className="px-4 py-3">Category / Warranty</th>
                <th className="px-4 py-3">Cost Price</th>
                <th className="px-4 py-3">Selling Price</th>
                <th className="px-4 py-3">Stock Level</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 && (
                <EmptyRow colSpan={canDelete ? 7 : 6}>
                  {q || lowOnly
                    ? 'No parts match your search.'
                    : side === 'warranty'
                      ? 'No parts with a warranty yet — set Warranty when adding or editing a part.'
                      : 'No parts here.'}
                </EmptyRow>
              )}
              {shown.map((p) => {
                const low = p.stock <= p.minStock;
                return (
                  <tr key={p.id} className={selectedSet.has(p.id) ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'}>
                    {canDelete && (
                      <td className="py-3.5 pr-1 pl-4">
                        <input
                          type="checkbox"
                          checked={selectedSet.has(p.id)}
                          onChange={() => toggleOne(p.id)}
                          className="rounded"
                          aria-label={`Select ${p.name}`}
                        />
                      </td>
                    )}
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-900">{p.name}</div>
                      <div className="font-mono text-xs text-slate-400">{p.sku}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-slate-700">{p.category}</span>
                      {p.warranty && <div className="mt-1 text-[11px] whitespace-nowrap text-violet-700">🛡 {p.warranty}</div>}
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap text-slate-500">{formatLKR(p.costPrice)}</td>
                    <td className="px-4 py-3.5 font-semibold whitespace-nowrap text-slate-900">{formatLKR(p.sellingPrice)}</td>
                    <td className="px-4 py-3.5">
                      <Badge cls={low ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}>
                        {p.stock} units {low && '(Low Stock)'}
                      </Badge>
                      <div className="mt-0.5 text-[11px] text-slate-400">Min: {p.minStock}</div>
                    </td>
                    <td className="space-x-1.5 px-4 py-3.5 text-right whitespace-nowrap">
                      <button onClick={() => setEditing(p)} className={btn('secondary', 'sm')} title="Edit part">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() =>
                            confirm(
                              `Delete ${p.name} (${p.sku})${p.stock ? ` — ${p.stock} in stock` : ''}?\n\nPast invoices, job cards and supplier bills keep their lines. This cannot be undone.`,
                            ) && run(() => deletePart(p.id))
                          }
                          className={`${btn('secondary', 'sm')} text-rose-600 hover:bg-rose-50 hover:text-rose-700`}
                          title="Delete part"
                          aria-label={`Delete ${p.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {/* Paging */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
          <span>
            Showing <strong className="text-slate-800">{firstShown.toLocaleString()}</strong>–
            <strong className="text-slate-800">{(firstShown ? firstShown + shown.length - 1 : 0).toLocaleString()}</strong> of{' '}
            <strong className="text-slate-800">{filtered.length.toLocaleString()}</strong> part{filtered.length === 1 ? '' : 's'}
            {filtered.length !== parts.length && <> (catalogue: {parts.length.toLocaleString()})</>}
          </span>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5">
              Rows per page
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
              >
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n ? n.toLocaleString() : 'All'}
                  </option>
                ))}
              </select>
            </label>
            {pageCount > 1 && (
              <>
                <button onClick={() => setPage(current - 1)} disabled={current <= 1} className={btn('secondary', 'sm')} title="Previous page">
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="tabular-nums">
                  Page {current.toLocaleString()} of {pageCount.toLocaleString()}
                </span>
                <button onClick={() => setPage(current + 1)} disabled={current >= pageCount} className={btn('secondary', 'sm')} title="Next page">
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add New Spare Part' : 'Edit Spare Part'}>
        {editing && <PartForm part={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      </Modal>
    </>
  );
}

export function PartForm({ part, onClose }: { part: Part | null; onClose: () => void }) {
  const { pending, run } = useAction();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = formToObject(e.currentTarget) as unknown as PartInput;
        run(() => (part ? updatePart(part.id, f) : addPart(f)), onClose);
      }}
      className="space-y-4 p-6"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>SKU Code *</label>
          <input required name="sku" defaultValue={part?.sku} placeholder="e.g. OIL-HAV-20W50" className={`${inputCls} uppercase`} />
        </div>
        <div>
          <label className={labelCls}>Category *</label>
          <select name="category" defaultValue={part?.category ?? PART_CATEGORIES[0]} className={inputCls}>
            {(part && !PART_CATEGORIES.includes(part.category as never) ? [part.category, ...PART_CATEGORIES] : PART_CATEGORIES).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className={labelCls}>Part / Lubricant Name *</label>
        <input required name="name" defaultValue={part?.name} placeholder="e.g. Havoline Super 4T 20W-40 (1L)" className={inputCls} />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <label className={labelCls}>Cost (LKR) *</label>
          <input required type="number" min={0} step="0.01" name="costPrice" defaultValue={part?.costPrice} placeholder="2100" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Selling (LKR) *</label>
          <input required type="number" min={0} step="0.01" name="sellingPrice" defaultValue={part?.sellingPrice} placeholder="2750" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>{part ? 'Stock Qty *' : 'Initial Qty *'}</label>
          <input required type="number" min={0} name="stock" defaultValue={part?.stock ?? 10} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Min Alert *</label>
          <input required type="number" min={0} name="minStock" defaultValue={part?.minStock ?? 4} className={inputCls} />
        </div>
      </div>
      <div>
        <label className={labelCls}>
          Warranty <InfoTip>Printed on the invoice under this part.</InfoTip>
        </label>
        <input
          name="warranty"
          list="warranty-suggestions"
          maxLength={50}
          defaultValue={part?.warranty ?? ''}
          placeholder="e.g. 6 months — leave empty if none"
          className={inputCls}
        />
        <datalist id="warranty-suggestions">
          {WARRANTY_SUGGESTIONS.map((w) => (
            <option key={w} value={w} />
          ))}
        </datalist>
      </div>
      <ModalFooter onCancel={onClose} submitLabel={part ? 'Save Changes' : 'Add to Inventory'} pending={pending} />
    </form>
  );
}
