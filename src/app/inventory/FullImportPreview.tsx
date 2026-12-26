'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, CircleAlert, PackagePlus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { btn } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { formatLKR } from '@/lib/format';
import { DEFAULT_CATEGORY, DEFAULT_MIN_STOCK, IMPORT_COLUMNS, IMPORT_BATCH_ROWS, labelOf, type ImportKey, type ImportRow } from '@/lib/inventory-import';
import type { ImportOptions } from '@/actions/inventory';
import type { PreviewEditing, PreviewRow, PriceListPlan, SendRow } from './PriceListPreview';
import { RowActions, RowEditor } from './ImportRowEdit';

type Tab = 'existing' | 'new' | 'problems';
const SHOW = 500;
const n = (v: number) => v.toLocaleString();
const round2 = (v: number) => Math.round(v * 100) / 100;
const NUMERIC = new Set<ImportKey>(['costPrice', 'sellingPrice', 'stock', 'minStock']);
/** Every field a new part is saved with (missing ones come from the defaults). */
const NEW_ITEM_FIELDS: ImportKey[] = ['sku', 'name', 'category', 'costPrice', 'sellingPrice', 'stock', 'minStock'];

/** Values used for a new part when the file has no value for that field. */
interface Defaults {
  category: string;
  selling: string;
  costMode: 'pct' | 'fixed';
  cost: string;
  stock: string;
  minStock: string;
}

/** A new part's values: from the file where it has them, else from the defaults (and which came from the defaults). */
type Filled = { values: Partial<ImportRow>; fromDefault: Set<ImportKey>; missing: string[] };

const numOrNull = (s: string) => (s.trim() === '' ? null : Number(s));
/** Fixed values for a new part where the file has none (price and cost can be set later in Spare Parts). */
const defaults: Defaults = { category: DEFAULT_CATEGORY, selling: '0', costMode: 'pct', cost: '0', stock: '0', minStock: String(DEFAULT_MIN_STOCK) };

/**
 * Full import review. The rows are split into
 * (1) Existing parts — SKU found in inventory: updated with the mapped columns (or skipped);
 * (2) New Items — SKU not in inventory: ticked ones are added as new parts (fields the file lacks come from the defaults),
 *     unticked ones are skipped; any row can also be removed from the import, one by one or in bulk;
 * (3) Problems — rows that can't be read: skipped, never blocking the rest.
 * Nothing is saved until the single confirmation.
 */
export function FullImportPreview({
  rows,
  fields,
  opts,
  setOpts,
  editing,
  pending,
  progress,
  onApply,
  onCancel,
}: {
  rows: PreviewRow[];
  fields: ImportKey[];
  opts: ImportOptions;
  setOpts: (o: ImportOptions) => void;
  editing: PreviewEditing;
  pending: boolean;
  progress: { done: number; total: number } | null;
  onApply: (plan: PriceListPlan) => void;
  onCancel: () => void;
}) {
  const groups = useMemo(() => {
    const problems: PreviewRow[] = [];
    const existing: PreviewRow[] = [];
    const fresh: PreviewRow[] = [];
    for (const r of rows) {
      if (r.errors.length) problems.push(r);
      else if (r.current) existing.push(r);
      else fresh.push(r);
    }
    return { problems, existing, fresh, update: existing.filter((r) => r.action === 'update'), unchanged: existing.filter((r) => r.action !== 'update') };
  }, [rows]);

  const [tab, setTab] = useState<Tab>(groups.fresh.length && !groups.existing.length ? 'new' : 'existing');
  const [q, setQ] = useState('');
  // New items are always offered for adding; untick them (or "Untick all") to skip.
  const [newChoice] = useState<'add' | 'skip'>('add');
  // Unticked new items (by row number) — every new item that can be added is ticked to start with.
  const [unticked, setUnticked] = useState<Set<number>>(new Set());
  const [confirming, setConfirming] = useState(false);

  const d = {
    selling: numOrNull(defaults.selling),
    cost: numOrNull(defaults.cost),
    stock: numOrNull(defaults.stock),
    minStock: numOrNull(defaults.minStock),
  };
  const defaultsError = !defaults.category.trim()
    ? 'Choose a category for new parts.'
    : d.selling !== null && !(Number.isFinite(d.selling) && d.selling >= 0)
      ? 'The default selling price must be a number ≥ 0.'
      : !(d.cost !== null && Number.isFinite(d.cost) && d.cost >= 0 && (defaults.costMode === 'fixed' || d.cost <= 100))
        ? defaults.costMode === 'pct'
          ? 'Cost price must be 0 – 100 % of the selling price.'
          : 'The default cost price must be a number ≥ 0.'
        : !(d.stock !== null && Number.isInteger(d.stock) && d.stock >= 0) || !(d.minStock !== null && Number.isInteger(d.minStock) && d.minStock >= 0)
          ? 'Opening stock and min stock must be whole numbers ≥ 0.'
          : '';

  const fill = (r: PreviewRow): Filled => {
    const fromDefault = new Set<ImportKey>();
    const pick = <T,>(k: ImportKey, fileValue: T | null, def: T | null): T | null => {
      if (fileValue !== null && fileValue !== undefined) return fileValue;
      if (def !== null) fromDefault.add(k);
      return def;
    };
    const sellingPrice = pick('sellingPrice', r.row.sellingPrice, d.selling);
    const costDefault =
      d.cost === null ? null : defaults.costMode === 'pct' ? (sellingPrice === null ? null : round2((sellingPrice * d.cost) / 100)) : d.cost;
    const values: Partial<ImportRow> = {
      sku: r.row.sku,
      name: r.row.name,
      category: pick('category', r.row.category, defaults.category.trim() || null),
      costPrice: pick('costPrice', r.row.costPrice, costDefault),
      sellingPrice,
      stock: pick('stock', r.row.stock, d.stock),
      minStock: pick('minStock', r.row.minStock, d.minStock),
      warranty: r.row.warranty,
    };
    const missing = [!values.name && 'Part Name', values.sellingPrice === null && 'Selling Price', values.costPrice === null && 'Cost Price'].filter(Boolean) as string[];
    return { values, fromDefault, missing };
  };
  const filled = new Map(groups.fresh.map((r) => [r.line, fill(r)]));
  const addable = groups.fresh.filter((r) => filled.get(r.line)!.missing.length === 0);
  const toAdd = newChoice === 'add' && !defaultsError ? addable.filter((r) => !unticked.has(r.line)) : [];
  const toUpdate = opts.existing === 'update' ? groups.update : [];
  const nothingToDo = toAdd.length === 0 && toUpdate.length === 0;
  const updateFields = fields.filter((k) => k !== 'sku');
  const sellingMapped = fields.includes('sellingPrice');

  const buildPlan = (): PriceListPlan => {
    const adding = toAdd.length > 0;
    const sendFields = adding ? IMPORT_COLUMNS.map((c) => c.key).filter((k) => fields.includes(k) || NEW_ITEM_FIELDS.includes(k)) : fields;
    const send: SendRow[] = [
      // Existing parts: the mapped columns only (others null = unchanged).
      ...toUpdate.map((r) => ({ line: r.line, row: Object.fromEntries(fields.map((k) => [k, r.row[k]])) as Partial<ImportRow> })),
      ...toAdd.map((r) => ({ line: r.line, row: filled.get(r.line)!.values })),
    ].sort((a, b) => a.line - b.line);
    const skippedNew = groups.fresh.length - toAdd.length;
    const skipped = [
      opts.existing === 'skip' && groups.update.length && `${n(groups.update.length)} existing parts skipped`,
      groups.unchanged.length && `${n(groups.unchanged.length)} existing parts with nothing to change`,
      skippedNew && `${n(skippedNew)} new items skipped`,
      groups.problems.length && `${n(groups.problems.length)} rows with problems skipped`,
    ].filter(Boolean);
    return {
      rows: send,
      fields: sendFields,
      opts,
      columnsText: `${updateFields.map(labelOf).join(', ') || 'none'}${adding ? `; ${toAdd.length} new parts added` : ''}`,
      summary: `${n(toUpdate.length)} updated, ${n(toAdd.length)} added${skipped.length ? ` (${skipped.join(', ')})` : ''}`,
    };
  };

  const list = tab === 'existing' ? groups.existing : tab === 'new' ? groups.fresh : groups.problems;
  const s = q.trim().toUpperCase();
  const visible = s ? list.filter((r) => r.row.sku.includes(s) || (r.row.name ?? r.current?.name ?? '').toUpperCase().includes(s)) : list;
  const shown = visible.slice(0, SHOW);

  const headerBox = useRef<HTMLInputElement>(null);
  const visibleAddable = visible.filter((r) => filled.get(r.line)?.missing.length === 0);
  const allTicked = visibleAddable.length > 0 && visibleAddable.every((r) => !unticked.has(r.line));
  const someTicked = visibleAddable.some((r) => !unticked.has(r.line));
  useEffect(() => {
    if (headerBox.current) headerBox.current.indeterminate = someTicked && !allTicked;
  });
  const tickVisible = (on: boolean) =>
    setUnticked((u) => {
      const next = new Set(u);
      for (const r of visibleAddable) {
        if (on) next.delete(r.line);
        else next.add(r.line);
      }
      return next;
    });
  const toggle = (line: number) =>
    setUnticked((u) => {
      const next = new Set(u);
      if (next.has(line)) next.delete(line);
      else next.add(line);
      return next;
    });

  if (confirming) {
    const plan = buildPlan();
    return (
      <div className="space-y-3">
        <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4 text-sm">
          <p className="mb-2 font-semibold text-slate-900">Confirm the import</p>
          <ul className="space-y-1.5 text-slate-700">
            <li className="flex gap-2">
              <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              {toUpdate.length ? (
                <span>
                  Update <strong>{n(toUpdate.length)}</strong> existing part{toUpdate.length === 1 ? '' : 's'} — {updateFields.map(labelOf).join(', ')}
                  {fields.includes('stock') && (opts.stockMode === 'add' ? ' (quantity added to stock)' : ' (stock replaced)')}. Nothing else changes.
                </span>
              ) : (
                <span>No existing part is changed.</span>
              )}
            </li>
            <li className="flex gap-2">
              <PackagePlus className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              {toAdd.length ? (
                <span>
                  Add <strong>{n(toAdd.length)}</strong> new part{toAdd.length === 1 ? '' : 's'}. Where the file has no value: category <strong>{defaults.category}</strong>
                  {d.selling !== null && (
                    <>
                      , selling price <strong>{formatLKR(d.selling)}</strong>
                    </>
                  )}
                  , cost price <strong>{defaults.costMode === 'pct' ? `${d.cost}% of the selling price` : formatLKR(d.cost ?? 0)}</strong>, stock{' '}
                  <strong>{d.stock}</strong>, min stock <strong>{d.minStock}</strong>.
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
            {plan.rows.length > IMPORT_BATCH_ROWS && (
              <li className="text-xs text-slate-500">
                Sent in batches of {n(IMPORT_BATCH_ROWS)} rows; if one fails, the batches before it stay saved and the message says which rows to import again.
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
    { key: 'existing', label: 'Existing parts', count: groups.existing.length, cls: 'text-blue-700' },
    { key: 'new', label: 'New Items', count: groups.fresh.length, cls: 'text-emerald-700' },
    { key: 'problems', label: 'Problems', count: groups.problems.length, cls: 'text-rose-700' },
  ];
  const addMode = tab === 'new' && newChoice === 'add';
  const colCount =
    tab === 'new' ? (addMode ? 11 : 10) : 1 + fields.length + (tab === 'existing' && sellingMapped ? 3 : 0) + 2;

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
        {tab === 'problems' && groups.problems.length > 0 && (
          <InfoTip>These rows can&apos;t be read and are skipped — the rest is still imported. Edit a row to fix it, or remove it.</InfoTip>
        )}
        {tab === 'new' && groups.fresh.length > 0 && (
          <InfoTip>
            Ticked items are added as new parts; unticked ones are skipped. Fields the file doesn&apos;t have get defaults, shown in blue: category{' '}
            {DEFAULT_CATEGORY}, selling and cost price Rs. 0, stock 0, min stock {DEFAULT_MIN_STOCK}.
          </InfoTip>
        )}
        <span className="text-slate-500">
          {n(toUpdate.length)} to update · {n(toAdd.length)} to add
        </span>
        <div className="relative ml-auto">
          <Search className="absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a SKU or name…" className="rounded-md border border-slate-200 py-1 pr-2 pl-7 text-xs" />
        </div>
      </div>

      {tab === 'existing' && groups.existing.length > 0 && (
        <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 p-3 text-xs sm:grid-cols-2">
          <fieldset>
            <legend className="mb-1 font-semibold text-slate-700">SKUs already in inventory ({n(groups.existing.length)})</legend>
            <Radio
              checked={opts.existing === 'update'}
              onChange={() => setOpts({ ...opts, existing: 'update' })}
              label={`Update their ${updateFields.map(labelOf).join(', ') || 'mapped columns'} — nothing else changes`}
            />
            <Radio checked={opts.existing === 'skip'} onChange={() => setOpts({ ...opts, existing: 'skip' })} label="Skip them (only add new parts)" />
          </fieldset>
          {opts.existing === 'update' && fields.includes('stock') && (
            <fieldset>
              <legend className="mb-1 font-semibold text-slate-700">Stock quantity for existing parts</legend>
              <Radio checked={opts.stockMode === 'replace'} onChange={() => setOpts({ ...opts, stockMode: 'replace' })} label="Replace with the file's quantity (stock count)" />
              <Radio checked={opts.stockMode === 'add'} onChange={() => setOpts({ ...opts, stockMode: 'add' })} label="Add the file's quantity to current stock (new delivery)" />
            </fieldset>
          )}
        </div>
      )}

      {tab === 'new' && groups.fresh.length > 0 && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 text-xs">
          {newChoice === 'add' && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {defaultsError ? (
                <p className="col-span-full font-semibold text-rose-700">{defaultsError}</p>
              ) : (
                addable.length < groups.fresh.length && (
                  <p className="col-span-full text-amber-800">
                    {n(groups.fresh.length - addable.length)} item{groups.fresh.length - addable.length === 1 ? '' : 's'} can&apos;t be added yet — see the Result column
                    (edit the row).
                  </p>
                )
              )}
              <div className="col-span-full flex flex-wrap gap-3 text-[11px]">
                <button type="button" onClick={() => tickVisible(true)} className="font-semibold text-blue-700 hover:underline">
                  Tick all{s ? ' shown' : ''}
                </button>
                <button type="button" onClick={() => tickVisible(false)} className="font-semibold text-blue-700 hover:underline">
                  Untick all{s ? ' shown' : ''}
                </button>
                {editing.removeMany && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      const lines = visible.filter((r) => unticked.has(r.line) || filled.get(r.line)!.missing.length > 0).map((r) => r.line);
                      if (lines.length && confirm(`Remove ${n(lines.length)} unticked / incomplete new item${lines.length === 1 ? '' : 's'} from this import?`)) editing.removeMany!(lines);
                    }}
                    className="inline-flex items-center gap-1 font-semibold text-rose-600 hover:underline"
                  >
                    <Trash2 className="h-3 w-3" /> Remove unticked from the import
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-500">
            {tab === 'new' ? (
              <tr>
                {addMode && (
                  <th className="w-8 px-2 py-2">
                    <input ref={headerBox} type="checkbox" checked={allTicked} onChange={() => tickVisible(!allTicked)} aria-label="Tick all new items" />
                  </th>
                )}
                <th className="px-2 py-2">Row</th>
                <th className="px-2 py-2">SKU</th>
                <th className="px-2 py-2">Part Name</th>
                <th className="px-2 py-2">Category</th>
                <th className="px-2 py-2 text-right">Cost</th>
                <th className="px-2 py-2 text-right">Selling</th>
                <th className="px-2 py-2 text-right">Stock</th>
                <th className="px-2 py-2 text-right">Min</th>
                <th className="px-2 py-2">Result</th>
                <th className="px-2 py-2 text-right">Actions</th>
              </tr>
            ) : (
              <tr>
                <th className="px-2 py-2">Row</th>
                {fields.map((k) => (
                  <th key={k} className={`px-2 py-2 ${NUMERIC.has(k) ? 'text-right' : ''}`}>
                    {labelOf(k)}
                  </th>
                ))}
                {tab === 'existing' && sellingMapped && (
                  <>
                    <th className="px-2 py-2">Part in inventory</th>
                    <th className="px-2 py-2 text-right">Current price</th>
                    <th className="px-2 py-2 text-right">Change</th>
                  </>
                )}
                <th className="px-2 py-2">{tab === 'problems' ? 'Problem' : 'Result'}</th>
                <th className="px-2 py-2 text-right">Actions</th>
              </tr>
            )}
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map((r) => {
              const f = tab === 'new' ? filled.get(r.line)! : null;
              const ticked = !!f && f.missing.length === 0 && !unticked.has(r.line);
              return (
                <Fragment key={r.line}>
                  <tr className={tab === 'problems' ? 'bg-rose-50/50' : tab === 'new' && addMode && ticked ? 'bg-emerald-50/40' : ''}>
                    {tab === 'new' && f ? (
                      <>
                        {addMode && (
                          <td className="px-2 py-1.5">
                            <input type="checkbox" disabled={f.missing.length > 0} checked={ticked} onChange={() => toggle(r.line)} aria-label={`Add ${r.row.sku}`} />
                          </td>
                        )}
                        <td className="px-2 py-1.5 text-slate-400">{r.line}</td>
                        <td className="px-2 py-1.5 font-mono">{r.row.sku}</td>
                        <td className="max-w-56 truncate px-2 py-1.5" title={r.row.name ?? undefined}>
                          {r.row.name ?? <span className="text-rose-600">— missing —</span>}
                        </td>
                        <Val f={f} k="category" />
                        <Val f={f} k="costPrice" money />
                        <Val f={f} k="sellingPrice" money />
                        <Val f={f} k="stock" />
                        <Val f={f} k="minStock" />
                        <td className="px-2 py-1.5">
                          {newChoice === 'skip' ? (
                            <span className="text-slate-500">Skip</span>
                          ) : f.missing.length ? (
                            <span className="text-amber-700">Needs {f.missing.join(', ')}</span>
                          ) : ticked ? (
                            <span className="text-emerald-700">Add as new part</span>
                          ) : (
                            <span className="text-slate-500">Skip (unticked)</span>
                          )}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-2 py-1.5 text-slate-400">{r.line}</td>
                        {fields.map((k) => (
                          <td
                            key={k}
                            className={`px-2 py-1.5 ${k === 'sku' ? 'font-mono' : ''} ${NUMERIC.has(k) ? 'text-right whitespace-nowrap' : 'max-w-64 truncate'}`}
                            title={r.row[k] === null ? undefined : String(r.row[k])}
                          >
                            {r.row[k] === null || r.row[k] === '' ? (
                              <span className="text-slate-300">{tab === 'existing' ? 'keep' : '—'}</span>
                            ) : (k === 'costPrice' || k === 'sellingPrice') && Number.isFinite(r.row[k]) ? (
                              formatLKR(r.row[k] as number)
                            ) : (
                              String(r.row[k])
                            )}
                          </td>
                        ))}
                        {tab === 'existing' && sellingMapped && (
                          <>
                            <td className="max-w-56 truncate px-2 py-1.5 text-slate-600" title={r.current?.name}>
                              {r.current?.name ?? '—'}
                            </td>
                            <td className="px-2 py-1.5 text-right whitespace-nowrap text-slate-600">{r.current ? formatLKR(r.current.sellingPrice) : '—'}</td>
                            <td className="px-2 py-1.5 text-right whitespace-nowrap">
                              <Change from={r.current?.sellingPrice} to={r.row.sellingPrice} />
                            </td>
                          </>
                        )}
                        <td className="px-2 py-1.5">
                          {tab === 'problems' ? (
                            <span className="text-rose-700">{r.errors.join('; ')}</span>
                          ) : r.action !== 'update' ? (
                            <span className="text-slate-400">No change</span>
                          ) : opts.existing === 'skip' ? (
                            <span className="text-slate-500">Skip (already in inventory)</span>
                          ) : (
                            <span className="text-blue-700">Update</span>
                          )}
                        </td>
                      </>
                    )}
                    <td className="px-2 py-1 text-right">
                      <RowActions disabled={pending} editing={editing.line === r.line} onEdit={() => editing.start(r.line)} onRemove={() => editing.remove(r.line)} />
                    </td>
                  </tr>
                  {editing.line === r.line && (
                    <RowEditor
                      line={r.line}
                      fields={editing.fields}
                      initial={editing.valuesOf(r.line)}
                      colSpan={colCount}
                      onSave={(v) => editing.save(r.line, v)}
                      onCancel={editing.cancel}
                    />
                  )}
                </Fragment>
              );
            })}
            {visible.length === 0 && (
              <tr>
                <td colSpan={colCount} className="p-4 text-center text-slate-400">
                  {s ? 'No row matches the search.' : tab === 'existing' ? 'No SKU in the file is in inventory.' : tab === 'new' ? 'Every SKU is already in inventory.' : 'No problems.'}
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
            ? 'Nothing to import yet: no existing part changes and no new item is ticked.'
            : `Next: one confirmation — ${n(toUpdate.length)} update${toUpdate.length === 1 ? '' : 's'} and ${n(toAdd.length)} new part${toAdd.length === 1 ? '' : 's'}. Nothing is saved before you confirm.`}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={pending} className={btn('secondary')}>
            Cancel
          </button>
          <button type="button" disabled={nothingToDo || pending} onClick={() => setConfirming(true)} className={btn('primary')}>
            Review and confirm…
          </button>
        </div>
      </div>
    </div>
  );
}

/** A new item's value: from the file (plain) or from the defaults (blue, italic). */
function Val({ f, k, money }: { f: Filled; k: ImportKey; money?: boolean }) {
  const v = f.values[k];
  const def = f.fromDefault.has(k);
  return (
    <td className={`px-2 py-1.5 whitespace-nowrap ${k === 'category' ? '' : 'text-right'} ${def ? 'text-blue-700 italic' : ''}`} title={def ? 'Default (not in the file)' : undefined}>
      {v === null || v === undefined ? <span className="text-rose-600 not-italic">—</span> : money ? formatLKR(v as number) : String(v)}
    </td>
  );
}

function Radio({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 py-0.5 text-slate-700">
      <input type="radio" checked={checked} onChange={onChange} />
      {label}
    </label>
  );
}

function Change({ from, to }: { from?: number; to: number | null }) {
  if (from === undefined || to === null || !Number.isFinite(to)) return <span className="text-slate-300">—</span>;
  const diff = to - from;
  if (diff === 0) return <span className="text-slate-400">same</span>;
  const pct = from ? ` (${diff > 0 ? '+' : ''}${((diff / from) * 100).toFixed(1)}%)` : '';
  return (
    <span className={diff > 0 ? 'text-rose-700' : 'text-emerald-700'}>
      {diff > 0 ? '+' : '−'}
      {formatLKR(Math.abs(diff))}
      {pct}
    </span>
  );
}
