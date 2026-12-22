'use client';

import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CircleAlert, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { importParts, type ImportOptions } from '@/actions/inventory';
import { Modal, btn } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { downloadCsv, parseCsv } from '@/lib/csv';
import { formatLKR } from '@/lib/format';
import {
  IMPORT_BATCH_ROWS,
  IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  NEW_PART_FIELDS,
  TEMPLATE_ROWS,
  checkSheet,
  labelOf,
  mapHeaders,
  mappedFields,
  planRow,
  type ColumnMap,
  type ImportKey,
  type RowAction,
} from '@/lib/inventory-import';
import type { Part } from '@/lib/types';

/** The file as read: header row + data rows. */
type Sheet = { fileName: string; header: string[]; rows: unknown[][] };

async function readFile(file: File): Promise<unknown[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt')) return parseCsv(await file.text());
  if (name.endsWith('.xlsx')) {
    const { readSheet } = await import('read-excel-file/browser'); // loaded only when needed
    return (await readSheet(file)) as unknown[][];
  }
  if (name.endsWith('.xls')) throw new Error('Old .xls files are not supported — in Excel use "Save As" → Excel Workbook (.xlsx) or CSV.');
  throw new Error('Choose a .csv or .xlsx file.');
}

export function ImportPartsModal({ open, onClose, parts }: { open: boolean; onClose: () => void; parts: Part[] }) {
  if (!open) return null;
  return (
    <Modal open onClose={onClose} title="Import Spare Parts from CSV / Excel" size="max-w-5xl">
      <ImportForm onClose={onClose} parts={parts} />
    </Modal>
  );
}

const ACTION_LABEL: Record<RowAction, { text: string; cls: string }> = {
  create: { text: 'New', cls: 'text-emerald-700' },
  update: { text: 'Update', cls: 'text-blue-700' },
  unchanged: { text: 'No change (empty cells)', cls: 'text-slate-400' },
  'not-found': { text: 'Not in inventory — skipped', cls: 'text-amber-700' },
  error: { text: 'Error', cls: 'text-rose-700' },
};

function ImportForm({ onClose, parts }: { onClose: () => void; parts: Part[] }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  // Which file column each field comes from (guessed from the header, changeable below).
  const [columnMap, setColumnMap] = useState<ColumnMap>({});
  const [readError, setReadError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [opts, setOpts] = useState<ImportOptions>({ existing: 'update', stockMode: 'replace' });
  const [showOnlyErrors, setShowOnlyErrors] = useState(false);
  const toast = useToast();
  const router = useRouter();
  // Rows saved so far while a large file is sent batch by batch; null = not importing.
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const pending = progress !== null;

  const existingSkus = useMemo(() => new Set(parts.map((p) => p.sku.toUpperCase())), [parts]);
  const fields = mappedFields(columnMap);
  const updateFields = fields.filter((k) => k !== 'sku');
  const canCreate = NEW_PART_FIELDS.every((k) => fields.includes(k));

  // Rows checked with the current mapping, and what will happen to each.
  const planned = useMemo(() => {
    if (!sheet || columnMap.sku === undefined) return null;
    const { checked } = checkSheet([sheet.header, ...sheet.rows], columnMap);
    return checked.map((c) => {
      if (c.errors.length) return { ...c, action: 'error' as RowAction };
      const p = planRow(c.row, existingSkus.has(c.row.sku), mappedFields(columnMap));
      return { ...c, action: p.action, errors: p.errors };
    });
  }, [sheet, columnMap, existingSkus]);

  const stats = useMemo(() => {
    if (!planned) return null;
    const n = (a: RowAction) => planned.filter((r) => r.action === a).length;
    return { total: planned.length, invalid: n('error'), isNew: n('create'), isExisting: n('update'), notFound: n('not-found'), unchanged: n('unchanged') };
  }, [planned]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setReadError(null);
    setSheet(null);
    try {
      const rows = await readFile(file);
      if (rows.length === 0) throw new Error('The file is empty.');
      const header = rows[0].map((h) => String(h ?? '').trim());
      const data = rows.slice(1);
      if (data.length === 0) throw new Error('The file has a header row but no data rows.');
      if (data.length > MAX_IMPORT_ROWS) throw new Error(`The file has ${data.length.toLocaleString()} rows — import at most ${MAX_IMPORT_ROWS.toLocaleString()} at a time.`);
      setSheet({ fileName: file.name, header, rows: data });
      setColumnMap(mapHeaders(header).map);
    } catch (e) {
      setReadError(e instanceof Error ? e.message : 'Could not read the file.');
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  /** Point a file column at a field (or nothing); a field is read from one column only. */
  const mapColumn = (index: number, key: ImportKey | '') =>
    setColumnMap((m) => {
      const next: ColumnMap = {};
      for (const [k, v] of Object.entries(m) as [ImportKey, number][]) if (v !== index && k !== key) next[k] = v;
      if (key) next[key] = index;
      return next;
    });

  /** Send the rows in batches of IMPORT_BATCH_ROWS (each batch all-or-nothing); stop at the first failed batch. */
  const runImport = async () => {
    if (!planned || !stats) return;
    // Only rows that change something are sent.
    const all = planned.filter((r) => r.action === 'create' || (r.action === 'update' && opts.existing === 'update'));
    setProgress({ done: 0, total: all.length });
    let done = 0;
    try {
      for (let i = 0; i < all.length; i += IMPORT_BATCH_ROWS) {
        const batch = all.slice(i, i + IMPORT_BATCH_ROWS);
        const res = await importParts(
          batch.map((c) => Object.fromEntries(fields.map((k) => [k, c.row[k]]))),
          opts,
          batch[0].line,
          fields,
        );
        if (!res.ok) {
          const saved = done
            ? ` Rows up to ${all[done - 1].line} were already imported; row ${all[done].line} onwards was not — import only the remaining rows.`
            : ' Nothing was imported.';
          toast(res.error + saved, 'error');
          if (done) router.refresh();
          return;
        }
        done += batch.length;
        setProgress({ done, total: all.length });
      }
      const updated = opts.existing === 'update' ? stats.isExisting : 0;
      const skipped = [
        opts.existing === 'skip' && stats.isExisting && `${stats.isExisting.toLocaleString()} skipped (already existed)`,
        stats.notFound && `${stats.notFound.toLocaleString()} skipped (SKU not in inventory)`,
        stats.unchanged && `${stats.unchanged.toLocaleString()} unchanged`,
      ].filter(Boolean);
      toast(`Import complete: ${stats.isNew.toLocaleString()} added, ${updated.toLocaleString()} updated${skipped.length ? `, ${skipped.join(', ')}` : ''}`);
      router.refresh();
      onClose();
    } catch {
      toast(
        done
          ? `Connection lost after ${done.toLocaleString()} of ${all.length.toLocaleString()} rows (up to row ${all[done - 1].line}). Import only the remaining rows.`
          : 'Request failed. Is the server running?',
        'error',
      );
      if (done) router.refresh();
    } finally {
      setProgress(null);
    }
  };

  const visible = planned ? (showOnlyErrors ? planned.filter((r) => r.action === 'error') : planned) : [];
  const willWrite = stats ? stats.isNew + (opts.existing === 'update' ? stats.isExisting : 0) : 0;
  const canImport = !!stats && stats.invalid === 0 && willWrite > 0;
  const sample = sheet?.rows.find((r) => r.some((c) => String(c ?? '').trim() !== ''));

  return (
    <div className="space-y-4 p-6">
      {/* Step 1: template + file picker */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between">
        <p>
          Any columns, in any order — only <strong className="text-slate-900">SKU</strong> is required. A file with{' '}
          <strong>SKU + Selling Price</strong> updates only prices; <strong>SKU + Stock Qty</strong> only stock. Other details stay as they are.
          <span className="block text-slate-500">
            To add new parts the file also needs Part Name, Cost Price and Selling Price (missing Category → “Other”, Stock → 0, Min Stock → 5).
          </span>
        </p>
        <button type="button" onClick={() => downloadCsv('inventory-import-template.csv', TEMPLATE_ROWS)} className={`${btn('secondary', 'sm')} shrink-0`}>
          <Download className="h-3.5 w-3.5" /> Download template
        </button>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          handleFile(e.dataTransfer.files[0]);
        }}
        onClick={() => inputRef.current?.click()}
        className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
          dragOver ? 'border-blue-500 bg-blue-50' : 'border-slate-300 hover:border-blue-400 hover:bg-slate-50'
        }`}
      >
        <FileSpreadsheet className="h-7 w-7 text-slate-400" />
        <p className="text-sm font-medium text-slate-800">{reading ? 'Reading file…' : sheet ? `${sheet.fileName} — choose another file` : 'Drop a CSV or Excel file here, or click to browse'}</p>
        <p className="text-xs text-slate-500">.csv or .xlsx • first sheet is used • up to {MAX_IMPORT_ROWS.toLocaleString()} rows</p>
        <input ref={inputRef} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(e) => handleFile(e.target.files?.[0])} />
      </div>

      {readError && <ErrorBox>{readError}</ErrorBox>}

      {/* Step 2: map the file's columns */}
      {sheet && (
        <div className="rounded-lg border border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <span className="font-semibold text-slate-700">Match the file&apos;s columns</span>
            <span className="text-slate-500">
              {columnMap.sku === undefined ? (
                <span className="font-semibold text-rose-700">Pick the column that holds the SKU.</span>
              ) : updateFields.length ? (
                <>
                  Updates <strong className="text-slate-800">{updateFields.map(labelOf).join(', ')}</strong> on matching SKUs
                  {canCreate ? ' and adds new SKUs' : ' — new SKUs are skipped'}
                </>
              ) : (
                <span className="text-amber-700">Map at least one more column (e.g. Selling Price or Stock Qty).</span>
              )}
            </span>
          </div>
          <div className="max-h-56 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-white text-slate-500">
                <tr className="border-b border-slate-100">
                  <th className="px-3 py-1.5">File column</th>
                  <th className="px-3 py-1.5">First value</th>
                  <th className="px-3 py-1.5">Import as</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sheet.header.map((h, i) => {
                  const key = (Object.entries(columnMap) as [ImportKey, number][]).find(([, v]) => v === i)?.[0] ?? '';
                  return (
                    <tr key={i} className={key ? '' : 'text-slate-400'}>
                      <td className="px-3 py-1.5 font-medium">{h || <em>Column {i + 1}</em>}</td>
                      <td className="max-w-56 truncate px-3 py-1.5">{String(sample?.[i] ?? '') || '—'}</td>
                      <td className="px-3 py-1">
                        <select
                          value={key}
                          disabled={pending}
                          onChange={(e) => mapColumn(i, e.target.value as ImportKey | '')}
                          className={`rounded-md border px-2 py-1 text-xs ${key ? 'border-blue-300 bg-blue-50 text-blue-800' : 'border-slate-200 bg-white text-slate-500'}`}
                        >
                          <option value="">— Ignore —</option>
                          {IMPORT_COLUMNS.map((c) => (
                            <option key={c.key} value={c.key}>
                              {c.label}
                              {c.key === 'sku' ? ' (match by)' : ''}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Step 3: preview */}
      {planned && stats && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Stat cls="bg-slate-100 text-slate-700">{stats.total.toLocaleString()} rows</Stat>
            {stats.isNew > 0 && <Stat cls="bg-emerald-50 text-emerald-700">{stats.isNew.toLocaleString()} new</Stat>}
            <Stat cls="bg-blue-50 text-blue-700">{stats.isExisting.toLocaleString()} to update</Stat>
            {stats.notFound > 0 && <Stat cls="bg-amber-50 text-amber-700">{stats.notFound.toLocaleString()} not in inventory</Stat>}
            {stats.unchanged > 0 && <Stat cls="bg-slate-100 text-slate-500">{stats.unchanged.toLocaleString()} no change</Stat>}
            {stats.invalid > 0 && <Stat cls="bg-rose-50 text-rose-700">{stats.invalid.toLocaleString()} with errors</Stat>}
            {stats.invalid > 0 && (
              <label className="ml-auto flex items-center gap-1.5 text-slate-600">
                <input type="checkbox" checked={showOnlyErrors} onChange={(e) => setShowOnlyErrors(e.target.checked)} /> Show only rows with errors
              </label>
            )}
          </div>

          <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-2 py-2">Row</th>
                  {fields.map((k) => (
                    <th key={k} className={`px-2 py-2 ${NUMERIC.has(k) ? 'text-right' : ''}`}>
                      {labelOf(k)}
                    </th>
                  ))}
                  <th className="px-2 py-2">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.slice(0, 500).map(({ line, row, errors, action }) => (
                  <tr key={line} className={errors.length ? 'bg-rose-50/60' : ''}>
                    <td className="px-2 py-1.5 text-slate-400">{line}</td>
                    {fields.map((k) => (
                      <td
                        key={k}
                        className={`px-2 py-1.5 ${k === 'sku' ? 'font-mono' : ''} ${NUMERIC.has(k) ? 'text-right whitespace-nowrap' : 'max-w-64 truncate'}`}
                        title={row[k] === null ? undefined : String(row[k])}
                      >
                        {row[k] === null || row[k] === '' ? (
                          <span className="text-slate-300">{action === 'update' || action === 'unchanged' ? 'keep' : '—'}</span>
                        ) : k === 'costPrice' || k === 'sellingPrice' ? (
                          formatLKR(row[k])
                        ) : (
                          String(row[k])
                        )}
                      </td>
                    ))}
                    <td className="px-2 py-1.5">
                      {errors.length ? (
                        <span className="text-rose-700">{errors.join('; ')}</span>
                      ) : action === 'update' && opts.existing === 'skip' ? (
                        <span className="text-slate-500">Skip (already in inventory)</span>
                      ) : (
                        <span className={ACTION_LABEL[action].cls}>{ACTION_LABEL[action].text}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {visible.length > 500 && <p className="p-2 text-center text-[11px] text-slate-400">Showing first 500 of {visible.length.toLocaleString()} rows.</p>}
          </div>

          {/* Step 4: options */}
          {stats.isExisting > 0 && (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 p-3 text-xs sm:grid-cols-2">
              <fieldset>
                <legend className="mb-1 font-semibold text-slate-700">SKUs already in inventory ({stats.isExisting.toLocaleString()})</legend>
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
        </>
      )}

      <div className="flex flex-col-reverse justify-between gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:items-center">
        <p className="text-xs text-slate-500">
          {stats && stats.invalid > 0
            ? 'Fix the highlighted rows in your file (or change the column matching) — nothing is imported until every row is valid.'
            : willWrite > IMPORT_BATCH_ROWS
              ? `Sent in batches of ${IMPORT_BATCH_ROWS.toLocaleString()} rows. If a batch fails, the batches before it stay imported and the message says which rows to import again.`
              : 'The import is all-or-nothing: if anything fails, no parts are changed.'}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={pending} className={btn('secondary')}>
            Cancel
          </button>
          <button type="button" disabled={!canImport || pending} onClick={() => void runImport()} className={btn('primary')}>
            <Upload className="h-4 w-4" />
            {progress
              ? `Importing… ${progress.done.toLocaleString()} / ${progress.total.toLocaleString()}`
              : canImport
                ? `Import ${willWrite.toLocaleString()} part${willWrite === 1 ? '' : 's'}`
                : 'Import'}
          </button>
        </div>
      </div>
    </div>
  );
}

const NUMERIC = new Set<ImportKey>(['costPrice', 'sellingPrice', 'stock', 'minStock']);

function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
      <p>{children}</p>
    </div>
  );
}

function Stat({ cls, children }: { cls: string; children: React.ReactNode }) {
  return <span className={`rounded-full px-2.5 py-1 font-semibold ${cls}`}>{children}</span>;
}

function Radio({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 py-0.5 text-slate-700">
      <input type="radio" checked={checked} onChange={onChange} />
      {label}
    </label>
  );
}
