'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, ShieldCheck, X } from 'lucide-react';
import { formatLKR } from '@/lib/format';
import type { Part } from '@/lib/types';
import type { WarrantyOption } from '@/lib/warranty-options';

const MAX_RESULTS = 50;

type Entry = { kind: 'part'; part: Part } | { kind: 'warranty'; w: WarrantyOption };
const entryKey = (e: Entry) => (e.kind === 'part' ? `p${e.part.id}` : `w${e.w.id}`);
const entrySku = (e: Entry) => (e.kind === 'part' ? e.part.sku : e.w.sku).trim().toLowerCase();

/** The same item in the other pool (same catalog part, or same SKU). */
function counterpart(e: Entry, parts: Part[], warranty: WarrantyOption[]): Entry | null {
  const sku = entrySku(e);
  if (e.kind === 'part') {
    const w = warranty.find((o) => (o.partId && o.partId === e.part.id) || o.sku.trim().toLowerCase() === sku);
    return w ? { kind: 'warranty', w } : null;
  }
  const p = parts.find((x) => (e.w.partId && x.id === e.w.partId) || x.sku.trim().toLowerCase() === sku);
  return p ? { kind: 'part', part: p } : null;
}

/** Search inventory by part name or SKU (item number) and pick one. Keyboard: ↑ ↓ Enter Esc. */
export function PartPicker({
  parts,
  value,
  onChange,
  name,
  className = '',
  autoFocus,
  blockOutOfStock = false,
  warranty = [],
  onPickWarranty,
  preferWarranty = false,
}: {
  parts: Part[];
  value: number | null;
  onChange: (part: Part | null) => void;
  /** When set, a hidden input with this name carries the selected part id (for plain forms). */
  name?: string;
  className?: string;
  autoFocus?: boolean;
  /** Invoices: parts with no stock left are shown but can't be picked. */
  blockOutOfStock?: boolean;
  /** Invoices: Replacement Stock parts reserved for the bike, searched together with retail stock. */
  warranty?: WarrantyOption[];
  onPickWarranty?: (w: WarrantyOption) => void;
  /** A warranty job card is active: a scanned item that is in both pools is taken from Replacement Stock. */
  preferWarranty?: boolean;
}) {
  const selected = parts.find((p) => p.id === value) ?? null;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // Scanned item found in both pools (no warranty job active): ask which pool it comes from.
  const [conflict, setConflict] = useState<{ part: Part; w: WarrantyOption } | null>(null);
  const [notice, setNotice] = useState('');
  const pools = !!onPickWarranty;

  const results = useMemo<Entry[]>(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const match = (hay: string) => terms.every((t) => hay.toLowerCase().includes(t));
    const list = terms.length ? parts.filter((p) => match(`${p.sku} ${p.name} ${p.category}`)) : parts;
    // Exact / prefix SKU matches first.
    const q = query.trim().toLowerCase();
    const retail = [...list].sort((a, b) => Number(b.sku.toLowerCase().startsWith(q)) - Number(a.sku.toLowerCase().startsWith(q))).slice(0, MAX_RESULTS);
    // Replacement Stock (only a few per bike) is listed first, so a reserved warranty part is never missed.
    const reserved = pools ? warranty.filter((w) => !terms.length || match(`${w.sku} ${w.partName} ${w.refNumber} ${w.claimNumber ?? ''}`)) : [];
    return [...reserved.map((w) => ({ kind: 'warranty' as const, w })), ...retail.map((part) => ({ kind: 'part' as const, part }))];
  }, [parts, query, warranty, pools]);

  useEffect(() => setActive(0), [query]);

  // Close when clicking outside.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Keep the highlighted row visible.
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const blocked = (p: Part) => blockOutOfStock && p.stock <= 0;
  const blockedEntry = (e: Entry) => e.kind === 'part' && blocked(e.part);
  const choose = (e: Entry) => {
    if (blockedEntry(e)) return;
    if (e.kind === 'part') onChange(e.part);
    else {
      onPickWarranty?.(e.w);
      onChange(null);
    }
    setQuery('');
    setOpen(false);
    setConflict(null);
  };
  /**
   * Enter / scan: an item that is in both pools is taken from Replacement Stock when a warranty job is active,
   * otherwise the cashier is asked which pool to deduct from. A click on a row is an explicit choice and is used as is.
   */
  const resolve = (e: Entry) => {
    const other = pools ? counterpart(e, parts, warranty) : null;
    if (!other) return choose(e);
    const w = e.kind === 'warranty' ? e.w : (other as Extract<Entry, { kind: 'warranty' }>).w;
    const part = e.kind === 'part' ? e.part : (other as Extract<Entry, { kind: 'part' }>).part;
    if (preferWarranty) {
      choose({ kind: 'warranty', w });
      setNotice(`${w.partName} taken from Replacement Stock (${w.refNumber}) — warranty job, free of charge.`);
      setTimeout(() => setNotice(''), 4000);
      return;
    }
    setOpen(false);
    setConflict({ part, w });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      // A barcode scanner types the SKU and presses Enter: an exact SKU match wins over the highlighted row.
      const q = query.trim().toLowerCase();
      const exact = q ? results.find((r) => entrySku(r) === q) : undefined;
      const pick = exact ?? (open ? results[active] : undefined);
      if (pick) {
        e.preventDefault(); // don't submit the surrounding form
        resolve(pick);
      }
    } else if (e.key === 'Escape' && (open || conflict)) {
      e.stopPropagation();
      setOpen(false);
      setConflict(null);
    }
  };

  return (
    <div ref={boxRef} className={`relative ${className}`}>
      {name && <input type="hidden" name={name} value={value ?? ''} />}
      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
      <input
        value={open || !selected ? query : `${selected.name} (${selected.sku})`}
        title={selected ? `${selected.name} (${selected.sku})` : undefined}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setConflict(null);
          if (selected) onChange(null);
        }}
        onFocus={(e) => {
          setOpen(true);
          e.currentTarget.select();
        }}
        onKeyDown={onKeyDown}
        autoFocus={autoFocus}
        placeholder={pools ? 'Search or scan — Retail & Replacement Stock…' : 'Search part name or item no. (SKU)…'}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-7 pl-8 text-xs focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
      />
      {(selected || query) && (
        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            onChange(null);
            setQuery('');
          }}
          className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
          title="Clear"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}

      {open && (
        <ul
          ref={listRef}
          role="listbox"
          className="absolute z-20 mt-1 max-h-64 w-full min-w-72 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          {results.length === 0 && <li className="px-3 py-2 text-xs text-slate-400">No parts match “{query}”.</li>}
          {results.map((entry, i) => {
            if (entry.kind === 'warranty') {
              const w = entry.w;
              return (
                <li
                  key={entryKey(entry)}
                  data-idx={i}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(entry);
                  }}
                  onMouseEnter={() => setActive(i)}
                  title="Reserved for this bike in Replacement Stock — included free of charge"
                  className={`flex cursor-pointer items-center gap-3 border-l-2 border-violet-400 px-3 py-1.5 text-xs ${i === active ? 'bg-violet-50' : 'bg-violet-50/30'}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium break-words text-slate-900">{w.partName}</span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {w.sku} • {w.refNumber}
                      {w.claimNumber ? ` • ${w.claimNumber}` : ''}
                    </span>
                  </span>
                  <span className="w-28 shrink-0 text-center">
                    <span className="inline-flex items-center gap-1 rounded border border-violet-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-violet-700">
                      <ShieldCheck className="h-3 w-3" /> Replacement
                    </span>
                  </span>
                  <span className="w-24 shrink-0 text-right">
                    <span className="block font-semibold text-violet-700">{formatLKR(0)}</span>
                    <span className="text-[11px] text-slate-500">{w.qty} reserved</span>
                  </span>
                </li>
              );
            }
            const p = entry.part;
            const low = p.stock <= p.minStock;
            return (
              <li
                key={entryKey(entry)}
                data-idx={i}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(entry);
                }}
                onMouseEnter={() => setActive(i)}
                aria-disabled={blocked(p)}
                title={blocked(p) ? 'Out of stock — cannot be added' : undefined}
                className={`flex items-center gap-3 px-3 py-1.5 text-xs ${blocked(p) ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'} ${i === active ? (blocked(p) ? 'bg-slate-50' : 'bg-blue-50') : ''}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words text-slate-900">{p.name}</span>
                  <span className="font-mono text-[11px] text-slate-500">{p.sku}</span>
                </span>
                <span className="w-24 shrink-0 text-right">
                  <span className="block font-semibold text-slate-900">{formatLKR(p.sellingPrice)}</span>
                  <span className={`text-[11px] ${p.stock <= 0 ? 'text-rose-600' : low ? 'text-amber-600' : 'text-slate-500'}`}>
                    {blocked(p) ? 'Out of stock' : `${p.stock} in stock`}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {conflict && (
        <div role="dialog" aria-label="Choose stock pool" className="absolute z-30 mt-1 w-full min-w-80 rounded-lg border border-amber-300 bg-white p-3 shadow-lg">
          <p className="text-xs font-semibold text-slate-800">
            {conflict.part.sku} is in both pools — which one should it come from?
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => choose({ kind: 'warranty', w: conflict.w })}
              className="rounded-lg border border-violet-300 bg-violet-50 px-2.5 py-2 text-left text-xs hover:bg-violet-100"
            >
              <span className="flex items-center gap-1 font-semibold text-violet-800">
                <ShieldCheck className="h-3.5 w-3.5" /> Replacement Stock
              </span>
              <span className="block text-[11px] text-slate-600">
                {conflict.w.refNumber} • {conflict.w.qty} reserved • {formatLKR(0)} warranty
              </span>
            </button>
            <button
              type="button"
              disabled={blocked(conflict.part)}
              onClick={() => choose({ kind: 'part', part: conflict.part })}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-left text-xs hover:bg-slate-50 disabled:opacity-50"
            >
              <span className="block font-semibold text-slate-800">Retail Stock</span>
              <span className="block text-[11px] text-slate-600">
                {formatLKR(conflict.part.sellingPrice)} • {blocked(conflict.part) ? 'out of stock' : `${conflict.part.stock} in stock`}
              </span>
            </button>
          </div>
          <button type="button" onClick={() => setConflict(null)} className="mt-2 text-[11px] text-slate-500 hover:underline">
            Cancel
          </button>
        </div>
      )}
      {notice && <p className="absolute z-30 mt-1 w-full rounded-md bg-violet-700 px-2.5 py-1.5 text-[11px] font-medium text-white shadow">{notice}</p>}
    </div>
  );
}
