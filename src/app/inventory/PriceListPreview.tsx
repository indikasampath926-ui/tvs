'use client';

import { Fragment, useMemo, useState } from 'react';
import { ArrowLeft, Check, CircleAlert, PackagePlus, Search, Tag } from 'lucide-react';
import { btn } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { formatLKR } from '@/lib/format';
import { DEFAULT_CATEGORY, DEFAULT_MIN_STOCK, type CheckedRow, type ImportKey, type ImportRow, type RowAction } from '@/lib/inventory-import';
import type { Part } from '@/lib/types';
import type { ImportOptions } from '@/actions/inventory';
import { RowActions, RowEditor, type EditField, type RowValues } from './ImportRowEdit';

/** Editing the import list in the preview (kept by the import screen, so the file's rows can be re-checked). */
export interface PreviewEditing {
  line: number | null;
  fields: EditField[];
  valuesOf: (line: number) => RowValues;
  start: (line: number) => void;
  save: (line: number, values: RowValues) => void;
  cancel: () => void;
  remove: (line: number) => void;
  /** Remove several rows from the import at once. */
  removeMany?: (lines: number[]) => void;
}

/** A file row as checked against inventory (current = the part with that Part Number, if any). */
export type PreviewRow = CheckedRow & { current?: Part; action?: RowAction };
/** One row sent to the server (its file row number + the values; null = leave as it is). */
export type SendRow = { line: number; row: Partial<ImportRow> };
/** What the confirmation applies, in one go. */
export interface PriceListPlan {
  rows: SendRow[];
  fields: ImportKey[];
  columnsText: string;
  summary: string;
  /** Full import: how existing SKUs are treated (a price list update always updates them). */
  opts?: ImportOptions;
}

type Tab = 'matched' | 'unmatched' | 'problems';
const SHOW = 500;
const n = (v: number) => v.toLocaleString();
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Price list update review. The file's rows are split into
 * (1) Matched — Part Number found in inventory: their selling price is updated to the new price;
 * (2) Not in inventory — skipped, or added as new parts (name from the Description column, the defaults below);
 * (3) Problems — rows that cannot be read (bad price, empty or repeated Part Number): always skipped, never blocking.
 * Nothing is saved until the single confirmation.
 */
export function PriceListPreview({
  rows,
  hasDescription,
  categories,
  pending,
  progress,
  onApply,
  onCancel,
  editing,
}: {
  rows: PreviewRow[];
  hasDescription: boolean;
  categories: string[];
  pending: boolean;
  progress: { done: number; total: number } | null;
  onApply: (plan: PriceListPlan) => void;
  onCancel: () => void;
  editing: PreviewEditing;
}) {
  const groups = useMemo(() => {
    const problems: PreviewRow[] = [];
    const update: PreviewRow[] = [];
    const same: PreviewRow[] = [];
    const noPrice: PreviewRow[] = [];
    const unmatched: PreviewRow[] = [];
    for (const r of rows) {
      if (r.errors.length) problems.push(r);
      else if (!r.current) unmatched.push(r);
      else if (r.row.sellingPrice === null) noPrice.push(r);
      else if (r.row.sellingPrice === r.current.sellingPrice) same.push(r);
      else update.push(r);
    }
    return { problems, update, same, noPrice, unmatched, matched: [...update, ...same, ...noPrice] };
  }, [rows]);

  // Why a row not in inventory cannot be added (empty = it can).
  const cannotAdd = (r: PreviewRow) =>
    !hasDescription ? 'Map the Description column to add it' : !r.row.name ? 'No description in the file' : r.row.sellingPrice === null ? 'No price in the file' : '';
  const addable = useMemo(() => groups.unmatched.filter((r) => !cannotAdd(r)), [groups.unmatched, hasDescription]);

  const [tab, setTab] = useState<Tab>('matched');
  const [q, setQ] = useState('');
  const [unmatchedChoice, setUnmatchedChoice] = useState<'skip' | 'add'>('skip');
  // Part Numbers ticked to be added (all addable ones to start with).
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const selected = picked ?? new Set(addable.map((r) => r.row.sku));
  const [category, setCategory] = useState(DEFAULT_CATEGORY);
  const [costPct, setCostPct] = useState('0');
  const [stock, setStock] = useState('0');
  const [minStock, setMinStock] = useState(String(DEFAULT_MIN_STOCK));
  const [confirming, setConfirming] = useState(false);

  const costPctNum = Number(costPct);
  const stockNum = Number(stock);
  const minNum = Number(minStock);
  const defaultsError =
    unmatchedChoice !== 'add'
      ? ''
      : !category.trim()
        ? 'Choose a category for the new parts.'
        : !(costPct.trim() !== '' && Number.isFinite(costPctNum) && costPctNum >= 0 && costPctNum <= 100)
          ? 'Cost price must be 0 – 100 % of the new price.'
          : !(Number.isInteger(stockNum) && stockNum >= 0) || !(Number.isInteger(minNum) && minNum >= 0)
            ? 'Stock and Min Stock must be whole numbers ≥ 0.'
            : '';

  const toAdd = unmatchedChoice === 'add' ? addable.filter((r) => selected.has(r.row.sku)) : [];
  const skippedUnmatched = groups.unmatched.length - toAdd.length;
  const nothingToDo = groups.update.length === 0 && toAdd.length === 0;
  const ups = groups.update.filter((r) => r.row.sellingPrice! > r.current!.sellingPrice).length;

  const buildPlan = (): PriceListPlan => {
    const adding = toAdd.length > 0;
    const fields: ImportKey[] = adding ? ['sku', 'name', 'category', 'costPrice', 'sellingPrice', 'stock', 'minStock'] : ['sku', 'sellingPrice'];
    const send: SendRow[] = [
      // Matched parts: only the selling price (everything else null = unchanged).
      ...groups.update.map((r) => ({ line: r.line, row: { sku: r.row.sku, sellingPrice: r.row.sellingPrice } })),
      ...toAdd.map((r) => ({
        line: r.line,
        row: {
          sku: r.row.sku,
          name: r.row.name,
          category: category.trim(),
          costPrice: round2((r.row.sellingPrice! * costPctNum) / 100),
          sellingPrice: r.row.sellingPrice,
          stock: stockNum,
          minStock: minNum,
        },
      })),
    ].sort((a, b) => a.line - b.line);
    const skipped = [
      groups.same.length && `${n(groups.same.length)} already at the new price`,
      groups.noPrice.length && `${n(groups.noPrice.length)} without a price in the file`,
      skippedUnmatched && `${n(skippedUnmatched)} not in inventory skipped`,
      groups.problems.length && `${n(groups.problems.length)} rows with problems skipped`,
    ].filter(Boolean);
    return {
      rows: send,
      fields,
      columnsText: adding ? `Selling Price; ${toAdd.length} new parts added` : 'Selling Price',
      summary: `${n(groups.update.length)} prices updated, ${n(toAdd.length)} new parts added${skipped.length ? ` (${skipped.join(', ')})` : ''}`,
    };
  };

  const list = tab === 'matched' ? groups.matched : tab === 'unmatched' ? groups.unmatched : groups.problems;
  const s = q.trim().toUpperCase();
  const visible = s ? list.filter((r) => r.row.sku.includes(s) || (r.row.name ?? r.current?.name ?? '').toUpperCase().includes(s)) : list;

  const togglePick = (sku: string) => {
    const next = new Set(selected);
    if (next.has(sku)) next.delete(sku);
    else next.add(sku);
    setPicked(next);
  };

  if (confirming) {
    const plan = buildPlan();
    return (
      <div className="space-y-3">
        <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4 text-sm">
          <p className="mb-2 font-semibold text-slate-900">Confirm the price list update</p>
          <ul className="space-y-1.5 text-slate-700">
            <li className="flex gap-2">
              <Tag className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <span>
                Update the selling price of <strong>{n(groups.update.length)}</strong> part{groups.update.length === 1 ? '' : 's'} to the file&apos;s new price
                {groups.update.length > 0 && (
                  <span className="text-slate-500">
                    {' '}
                    ({n(ups)} up, {n(groups.update.length - ups)} down)
                  </span>
                )}
                . Nothing else about them changes.
              </span>
            </li>
            <li className="flex gap-2">
              <PackagePlus className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              {toAdd.length ? (
                <span>
                  Add <strong>{n(toAdd.length)}</strong> new part{toAdd.length === 1 ? '' : 's'} — category <strong>{category}</strong>, cost price{' '}
                  <strong>{costPctNum}%</strong> of the new price, stock <strong>{stockNum}</strong>, min stock <strong>{minNum}</strong>.
                </span>
              ) : (
                <span>No new parts are added.</span>
              )}
            </li>
            {plan.summary.includes('(') && (
              <li className="flex gap-2 text-slate-500">
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Skipped: {plan.summary.slice(plan.summary.indexOf('(') + 1, -1)}.</span>
              </li>
            )}
          </ul>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <button type="button" onClick={() => setConfirming(false)} disabled={pending} className={btn('secondary')}>
            <ArrowLeft className="h-4 w-4" /> Back
          </button>
          <button type="button" onClick={() => onApply(plan)} disabled={pending} className={btn('primary')}>
            <Check className="h-4 w-4" />
            {progress ? `Saving… ${n(progress.done)} / ${n(progress.total)}` : 'Confirm and apply'}
          </button>
        </div>
      </div>
    );
  }

  const tabs: { key: Tab; label: string; count: number; cls: string }[] = [
    { key: 'matched', label: 'Matched', count: groups.matched.length, cls: 'text-blue-700' },
    { key: 'unmatched', label: 'Not in Inventory', count: groups.unmatched.length, cls: 'text-amber-700' },
    { key: 'problems', label: 'Problems', count: groups.problems.length, cls: 'text-rose-700' },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-3 py-1.5 font-semibold ${tab === t.key ? 'bg-slate-900 text-white' : `bg-white ring-1 ring-slate-200 hover:bg-slate-50 ${t.cls}`}`}
          >
            {t.label} ({n(t.count)})
          </button>
        ))}
        {tab === 'unmatched' && groups.unmatched.length > 0 && (
          <InfoTip>Name = the file&apos;s Description. Selling price = the new price. Everything can be edited later in Spare Parts.</InfoTip>
        )}
        {tab === 'problems' && groups.problems.length > 0 && (
          <InfoTip>These rows can&apos;t be read and are skipped — the rest of the file is still applied. Fix them in the file and import again if needed.</InfoTip>
        )}
        <span className="text-slate-500">
          {n(groups.update.length)} to update · {n(groups.same.length)} same price{groups.noPrice.length ? ` · ${n(groups.noPrice.length)} no price` : ''}
        </span>
        <div className="relative ml-auto">
          <Search className="absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a Part Number…" className="rounded-md border border-slate-200 py-1 pr-2 pl-7 text-xs" />
        </div>
      </div>

      {tab === 'unmatched' && groups.unmatched.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3 text-xs">
          <p className="mb-1.5 text-slate-700">These Part Numbers are not in Spare Parts. They don&apos;t stop the update — skip them, or add them as new parts.</p>
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={unmatchedChoice === 'skip'} onChange={() => setUnmatchedChoice('skip')} /> Skip them
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={unmatchedChoice === 'add'} onChange={() => setUnmatchedChoice('add')} /> Add the ticked ones as new parts
            </label>
          </div>
          {unmatchedChoice === 'add' && (
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Field label="Category">
                <input list="price-list-categories" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={60} className={inp} />
                <datalist id="price-list-categories">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </Field>
              <Field label="Cost price (% of new price)">
                <input type="number" min={0} max={100} step="0.1" value={costPct} onChange={(e) => setCostPct(e.target.value)} className={inp} />
              </Field>
              <Field label="Opening stock">
                <input type="number" min={0} step={1} value={stock} onChange={(e) => setStock(e.target.value)} className={inp} />
              </Field>
              <Field label="Min stock alert">
                <input type="number" min={0} step={1} value={minStock} onChange={(e) => setMinStock(e.target.value)} className={inp} />
              </Field>
              {!hasDescription && <p className="col-span-full font-semibold text-amber-800">Map a column to “Description” above to name the new parts.</p>}
              {defaultsError && <p className="col-span-full font-semibold text-rose-700">{defaultsError}</p>}
            </div>
          )}
        </div>
      )}

      <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-500">
            <tr>
              {tab === 'unmatched' && unmatchedChoice === 'add' && (
                <th className="w-8 px-2 py-2">
                  <input
                    type="checkbox"
                    aria-label="Tick all that can be added"
                    checked={addable.length > 0 && addable.every((r) => selected.has(r.row.sku))}
                    onChange={(e) => setPicked(new Set(e.target.checked ? addable.map((r) => r.row.sku) : []))}
                  />
                </th>
              )}
              <th className="px-2 py-2">Row</th>
              <th className="px-2 py-2">Part Number</th>
              <th className="px-2 py-2">{tab === 'matched' ? 'Part in inventory' : 'Description (file)'}</th>
              {tab === 'matched' && <th className="px-2 py-2 text-right">Current price</th>}
              <th className="px-2 py-2 text-right">New price</th>
              {tab === 'matched' && <th className="px-2 py-2 text-right">Change</th>}
              <th className="px-2 py-2">{tab === 'problems' ? 'Problem' : 'Result'}</th>
              <th className="px-2 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visible.slice(0, SHOW).map((r) => {
              const why = tab === 'unmatched' ? cannotAdd(r) : '';
              const adding = tab === 'unmatched' && unmatchedChoice === 'add' && !why && selected.has(r.row.sku);
              const cols = (tab === 'unmatched' && unmatchedChoice === 'add' ? 1 : 0) + (tab === 'matched' ? 8 : 6);
              return (
                <Fragment key={r.line}>
                <tr className={tab === 'problems' ? 'bg-rose-50/50' : ''}>
                  {tab === 'unmatched' && unmatchedChoice === 'add' && (
                    <td className="px-2 py-1.5">
                      <input type="checkbox" disabled={!!why} checked={adding} onChange={() => togglePick(r.row.sku)} aria-label={`Add ${r.row.sku}`} />
                    </td>
                  )}
                  <td className="px-2 py-1.5 text-slate-400">{r.line}</td>
                  <td className="px-2 py-1.5 font-mono">{r.row.sku || <span className="text-slate-300">—</span>}</td>
                  <td className="max-w-64 truncate px-2 py-1.5 text-slate-600" title={(tab === 'matched' ? r.current?.name : r.row.name) ?? undefined}>
                    {(tab === 'matched' ? r.current?.name : r.row.name) ?? '—'}
                  </td>
                  {tab === 'matched' && <td className="px-2 py-1.5 text-right whitespace-nowrap text-slate-600">{formatLKR(r.current!.sellingPrice)}</td>}
                  <td className="px-2 py-1.5 text-right whitespace-nowrap">
                    {r.row.sellingPrice === null || !Number.isFinite(r.row.sellingPrice) ? <span className="text-slate-300">—</span> : formatLKR(r.row.sellingPrice)}
                  </td>
                  {tab === 'matched' && (
                    <td className="px-2 py-1.5 text-right whitespace-nowrap">
                      <Change from={r.current!.sellingPrice} to={r.row.sellingPrice} />
                    </td>
                  )}
                  <td className="px-2 py-1.5">
                    {tab === 'problems' ? (
                      <span className="text-rose-700">{r.errors.join('; ')}</span>
                    ) : tab === 'matched' ? (
                      r.row.sellingPrice === null ? (
                        <span className="text-slate-400">No price — kept</span>
                      ) : r.row.sellingPrice === r.current!.sellingPrice ? (
                        <span className="text-slate-400">Same price</span>
                      ) : (
                        <span className="text-blue-700">Update price</span>
                      )
                    ) : adding ? (
                      <span className="text-emerald-700">Add as new part</span>
                    ) : (
                      <span className="text-amber-700">{why ? `Skip — ${why.toLowerCase()}` : 'Not in Inventory — skip'}</span>
                    )}
                  </td>
                  <td className="px-2 py-1 text-right">
                    <RowActions disabled={pending} editing={editing.line === r.line} onEdit={() => editing.start(r.line)} onRemove={() => editing.remove(r.line)} />
                  </td>
                </tr>
                {editing.line === r.line && (
                  <RowEditor
                    line={r.line}
                    fields={editing.fields}
                    initial={editing.valuesOf(r.line)}
                    colSpan={cols}
                    onSave={(v) => editing.save(r.line, v)}
                    onCancel={editing.cancel}
                  />
                )}
                </Fragment>
              );
            })}
            {visible.length === 0 && (
              <tr>
                <td colSpan={9} className="p-4 text-center text-slate-400">
                  {s ? 'No row matches the search.' : tab === 'matched' ? 'No Part Number in the file is in inventory.' : tab === 'unmatched' ? 'Every Part Number is in inventory.' : 'No problems.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {visible.length > SHOW && <p className="p-2 text-center text-[11px] text-slate-400">Showing the first {n(SHOW)} of {n(visible.length)} rows — search to find others.</p>}
      </div>

      <div className="flex flex-col-reverse justify-between gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:items-center">
        <p className="text-xs text-slate-500">
          {nothingToDo
            ? 'Nothing to change: no matched part has a different price and no new part is chosen.'
            : `Next: one confirmation — ${n(groups.update.length)} price update${groups.update.length === 1 ? '' : 's'}${toAdd.length ? ` and ${n(toAdd.length)} new part${toAdd.length === 1 ? '' : 's'}` : ''}. Nothing is saved before you confirm.`}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={pending} className={btn('secondary')}>
            Cancel
          </button>
          <button type="button" disabled={nothingToDo || !!defaultsError || pending} onClick={() => setConfirming(true)} className={btn('primary')}>
            Review and confirm…
          </button>
        </div>
      </div>
    </div>
  );
}

const inp = 'w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-0.5 block font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}

function Change({ from, to }: { from: number; to: number | null }) {
  if (to === null || !Number.isFinite(to)) return <span className="text-slate-300">—</span>;
  const d = to - from;
  if (d === 0) return <span className="text-slate-400">same</span>;
  const pct = from ? ` (${d > 0 ? '+' : ''}${((d / from) * 100).toFixed(1)}%)` : '';
  return (
    <span className={d > 0 ? 'text-rose-700' : 'text-emerald-700'}>
      {d > 0 ? '+' : '−'}
      {formatLKR(Math.abs(d))}
      {pct}
    </span>
  );
}
