'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';

/** Multi-select dropdown for service types: tick several in the list; the selected ones show as tags (× removes one). */
export function ServiceTypeSelect({
  options,
  selected,
  onToggle,
  placeholder = 'Select service types',
}: {
  options: string[];
  selected: string[];
  onToggle: (name: string) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDivElement>(null);

  // Close when clicking anywhere else.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.toLowerCase().includes(q)) : options;
  }, [options, query]);

  return (
    <div ref={box} className="relative">
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
          }
          if (e.key === 'Escape') setOpen(false);
        }}
        className="flex min-h-[42px] w-full cursor-pointer flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white py-1.5 pr-8 pl-2 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
      >
        {selected.length === 0 && <span className="px-1 text-slate-400">{placeholder}</span>}
        {selected.map((s) => (
          <span key={s} className="inline-flex items-center gap-1 rounded-full bg-blue-600 py-0.5 pr-1 pl-2.5 text-xs font-medium text-white">
            {s}
            <button
              type="button"
              title={`Remove ${s}`}
              onClick={(e) => {
                e.stopPropagation();
                onToggle(s);
              }}
              className="rounded-full p-0.5 hover:bg-blue-500"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <ChevronDown className={`pointer-events-none absolute top-1/2 right-2.5 h-4 w-4 -translate-y-1/2 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </div>

      {open && (
        <div className="absolute z-30 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
          {options.length > 6 && (
            <div className="border-b border-slate-100 p-2">
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
                placeholder="Search…"
                className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm outline-none focus:border-blue-400"
              />
            </div>
          )}
          <ul className="max-h-56 overflow-y-auto py-1 text-sm">
            {options.length === 0 && <li className="px-3 py-2 text-slate-400">No service types yet — add them in Settings → Service Types.</li>}
            {options.length > 0 && matches.length === 0 && <li className="px-3 py-2 text-slate-400">No matches</li>}
            {matches.map((o) => {
              const on = selected.includes(o);
              return (
                <li key={o}>
                  <button
                    type="button"
                    onClick={() => onToggle(o)}
                    className={`flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-blue-50 ${on ? 'font-medium text-blue-700' : 'text-slate-700'}`}
                  >
                    <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white'}`}>
                      {on && <Check className="h-3 w-3" />}
                    </span>
                    {o}
                  </button>
                </li>
              );
            })}
          </ul>
          {selected.length > 0 && (
            <div className="flex items-center justify-between border-t border-slate-100 px-3 py-1.5 text-xs">
              <span className="text-slate-500">{selected.length} selected</span>
              <button type="button" onClick={() => setOpen(false)} className="font-semibold text-blue-600 hover:text-blue-800">
                Done
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
