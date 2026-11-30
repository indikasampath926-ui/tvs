'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { inputCls } from './ui';

export interface SearchOption {
  value: number;
  label: string;
  /** Extra text shown after the label and included in the search (e.g. phone number). */
  hint?: string;
}

/** Letters and digits only, lower-case — so "wp7878" finds "WP-7878" and "0771234567" finds "077 123 4567". */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** A dropdown you can type into to filter its options. */
export function SearchSelect({
  options,
  value,
  onChange,
  placeholder,
  emptyText = 'No matches',
  disabled,
  clearable,
}: {
  options: SearchOption[];
  value: number;
  onChange: (value: number) => void;
  placeholder: string;
  emptyText?: string;
  disabled?: boolean;
  /** Shows an × to clear the selection (sets the value to 0). */
  clearable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const selected = options.find((o) => o.value === value);
  const matches = useMemo(() => {
    const q = norm(query);
    return q ? options.filter((o) => norm(`${o.label} ${o.hint ?? ''}`).includes(q)) : options;
  }, [options, query]);

  const openList = () => {
    setQuery('');
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };

  const choose = (o: SearchOption) => {
    onChange(o.value);
    setOpen(false);
    setQuery('');
  };

  const move = (delta: number) => {
    if (!matches.length) return;
    const next = (active + delta + matches.length) % matches.length;
    setActive(next);
    listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return openList();
      move(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter' && open) {
      e.preventDefault(); // don't submit the form
      if (matches[active]) choose(matches[active]);
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation(); // close the list, not the surrounding modal
      setOpen(false);
    }
  };

  const display = (o: SearchOption) => (o.hint ? `${o.label} (${o.hint})` : o.label);

  return (
    <div className="relative">
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        autoComplete="off"
        disabled={disabled}
        value={open ? query : selected ? display(selected) : ''}
        placeholder={open && selected ? display(selected) : placeholder}
        onFocus={openList}
        onClick={() => !open && openList()}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className={`${inputCls} pr-8`}
      />
      {clearable && selected && !open && !disabled ? (
        <button
          type="button"
          title="Clear"
          onClick={() => onChange(0)}
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
        >
          <X className="h-4 w-4" />
        </button>
      ) : (
        <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
      )}
      {open && (
        <ul
          id={listId}
          ref={listRef}
          role="listbox"
          className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg"
        >
          {matches.length === 0 && <li className="px-3 py-2 text-slate-400">{emptyText}</li>}
          {matches.map((o, i) => (
            <li
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              // mousedown (not click) so the input's blur doesn't close the list first
              onMouseDown={(e) => {
                e.preventDefault();
                choose(o);
              }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-3 py-2 ${i === active ? 'bg-blue-50 text-blue-700' : 'text-slate-700'} ${
                o.value === value ? 'font-semibold' : ''
              }`}
            >
              {o.label}
              {o.hint && <span className="ml-1.5 text-xs text-slate-400">{o.hint}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
