'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { formatLKR } from '@/lib/format';
import { WarrantyTag } from './WarrantyTag';
import type { Part } from '@/lib/types';

const MAX_RESULTS = 50;

/** Search inventory by part name or SKU (item number) and pick one. Keyboard: ↑ ↓ Enter Esc. */
export function PartPicker({
  parts,
  value,
  onChange,
  name,
  className = '',
  autoFocus,
  blockOutOfStock = false,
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
}) {
  const selected = parts.find((p) => p.id === value) ?? null;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const results = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = terms.length
      ? parts.filter((p) => {
          const hay = `${p.sku} ${p.name} ${p.category}`.toLowerCase();
          return terms.every((t) => hay.includes(t));
        })
      : parts;
    // Exact / prefix SKU matches first.
    const q = query.trim().toLowerCase();
    return [...list].sort((a, b) => Number(b.sku.toLowerCase().startsWith(q)) - Number(a.sku.toLowerCase().startsWith(q))).slice(0, MAX_RESULTS);
  }, [parts, query]);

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
  const choose = (p: Part) => {
    if (blocked(p)) return;
    onChange(p);
    setQuery('');
    setOpen(false);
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
      if (open && results[active]) {
        e.preventDefault(); // don't submit the surrounding form
        choose(results[active]);
      }
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div ref={boxRef} className={`relative ${className}`}>
      {name && <input type="hidden" name={name} value={value ?? ''} />}
      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
      <input
        value={open || !selected ? query : `${selected.name} (${selected.sku})`}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          if (selected) onChange(null);
        }}
        onFocus={(e) => {
          setOpen(true);
          e.currentTarget.select();
        }}
        onKeyDown={onKeyDown}
        autoFocus={autoFocus}
        placeholder="Search part name or item no. (SKU)…"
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
          {results.map((p, i) => {
            const low = p.stock <= p.minStock;
            return (
              <li
                key={p.id}
                data-idx={i}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(p);
                }}
                onMouseEnter={() => setActive(i)}
                aria-disabled={blocked(p)}
                title={blocked(p) ? 'Out of stock — cannot be added' : undefined}
                className={`flex items-center gap-3 px-3 py-1.5 text-xs ${blocked(p) ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'} ${i === active ? (blocked(p) ? 'bg-slate-50' : 'bg-blue-50') : ''}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-900">{p.name}</span>
                  <span className="font-mono text-[11px] text-slate-500">{p.sku}</span>
                </span>
                {/* Warranty in its own column, so every row lines up. */}
                <span className="w-28 shrink-0 text-center">
                  <WarrantyTag warranty={p.warranty} />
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
    </div>
  );
}
