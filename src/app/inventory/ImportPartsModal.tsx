'use client';

import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CircleAlert, Download, FileSpreadsheet } from 'lucide-react';
import { importParts, type ImportOptions } from '@/actions/inventory';
import { finishPriceListImport, startPriceListImport } from '@/actions/price-lists';
import { Modal, btn } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { InfoTip } from '@/components/InfoTip';
import { downloadCsv, parseCsv } from '@/lib/csv';
import {
  IMPORT_BATCH_ROWS,
  IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  NEW_PART_FIELDS,
  TEMPLATE_ROWS,
  checkSheet,
  findHeaderRow,
  labelOf,
  mapHeaders,
  mappedFields,
  planRow,
  type ColumnMap,
  type ImportKey,
  type RowAction,
} from '@/lib/inventory-import';
import { PART_CATEGORIES, type Part } from '@/lib/types';
import { PriceListPreview, type PriceListPlan, type SendRow } from './PriceListPreview';
import { FullImportPreview } from './FullImportPreview';
import type { EditField, RowValues } from './ImportRowEdit';

/** The file as read: header row + data rows. `headerLine` = the file row the column names are on (title lines above it are skipped). */
type Sheet = { fileName: string; header: string[]; rows: unknown[][]; headerLine: number };

/**
 * Price list update: only Part Number (SKU) → New Price (Selling Price) is read from the file, and only parts already in
 * inventory change. Full import: any columns, and new parts can be added.
 */
type Mode = 'price' | 'full';
const PRICE_FIELDS: ImportKey[] = ['sku', 'sellingPrice', 'name'];
const PRICE_LABEL: Partial<Record<ImportKey, string>> = {
  sku: 'Part Number (SKU)',
  sellingPrice: 'New Price (Selling Price)',
  name: 'Description (names new parts only)',
};
const onlyPriceFields = (m: ColumnMap): ColumnMap => Object.fromEntries(Object.entries(m).filter(([k]) => PRICE_FIELDS.includes(k as ImportKey)));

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
    <Modal open onClose={onClose} title="Price list update / Import Spare Parts (CSV / Excel)" size="max-w-5xl">
      <ImportForm onClose={onClose} parts={parts} />
    </Modal>
  );
}

function ImportForm({ onClose, parts }: { onClose: () => void; parts: Part[] }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [mode, setMode] = useState<Mode>('price');
  // Which file column each field comes from (guessed from the header, changeable below).
  const [columnMap, setColumnMap] = useState<ColumnMap>({});
  const [readError, setReadError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [opts, setOpts] = useState<ImportOptions>({ existing: 'update', stockMode: 'replace' });
  const toast = useToast();
  const router = useRouter();
  // Rows saved so far while a large file is sent batch by batch; null = not importing.
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const pending = progress !== null;
  const partsBySku = useMemo(() => new Map(parts.map((p) => [p.sku.toUpperCase(), p])), [parts]);
  const categories = useMemo(() => [...new Set([...PART_CATEGORIES, ...parts.map((p) => p.category)])].sort(), [parts]);
  const fields = mappedFields(columnMap);
  const updateFields = fields.filter((k) => k !== 'sku');
  const canCreate = NEW_PART_FIELDS.every((k) => fields.includes(k));

  // Changes made in the preview before importing: rows taken out, and cells edited (by file row number). The file is not changed.
  const [removed, setRemoved] = useState<Set<number>>(new Set());
  const [edits, setEdits] = useState<Record<number, RowValues>>({});
  const [editingLine, setEditingLine] = useState<number | null>(null);
  // The rows as they will be imported: removed rows become empty (and are left out), edited cells replace the file's.
  const effectiveRows = useMemo(() => {
    if (!sheet) return [];
    return sheet.rows.map((cells, i) => {
      const line = i + sheet.headerLine + 1;
      if (removed.has(line)) return [];
      const e = edits[line];
      if (!e) return cells;
      const c = [...cells];
      for (const [k, v] of Object.entries(e) as [ImportKey, string][]) {
        const col = columnMap[k];
        if (col !== undefined) {
          while (c.length <= col) c.push('');
          c[col] = v;
        }
      }
      return c;
    });
  }, [sheet, removed, edits, columnMap]);
  /** The cells of a row as currently shown (for the editor). */
  const valuesOf = (line: number): RowValues => {
    const cells = effectiveRows[line - (sheet?.headerLine ?? 1) - 1] ?? [];
    return Object.fromEntries(fields.map((k) => [k, String(cells[columnMap[k]!] ?? '').trim()])) as RowValues;
  };
  const saveRow = (line: number, values: RowValues) => {
    setEdits((all) => ({ ...all, [line]: { ...all[line], ...values } }));
    setEditingLine(null);
  };
  const removeRow = (line: number) => {
    setRemoved((s) => new Set(s).add(line));
    if (editingLine === line) setEditingLine(null);
  };
  const editFields = (labels?: Partial<Record<ImportKey, string>>): EditField[] => fields.map((k) => ({ key: k, label: labels?.[k] ?? labelOf(k) }));
  const editedCount = Object.keys(edits).filter((l) => !removed.has(Number(l))).length;

  // Rows checked with the current mapping, and what will happen to each.
  const planned = useMemo(() => {
    if (!sheet || columnMap.sku === undefined) return null;
    const { checked } = checkSheet([sheet.header, ...effectiveRows], columnMap, sheet.headerLine);
    return checked.map((c) => {
      const current = partsBySku.get(c.row.sku);
      if (c.errors.length) return { ...c, current, action: 'error' as RowAction };
      // A SKU not in inventory is a new item; what it still needs is filled in (or decided) in the review.
      const p = planRow(c.row, !!current, mappedFields(columnMap));
      return { ...c, current, action: p.action === 'error' ? ('not-found' as RowAction) : p.action, errors: [] };
    });
  }, [sheet, effectiveRows, columnMap, partsBySku, mode]);


  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setReadError(null);
    setSheet(null);
    setRemoved(new Set());
    setEdits({});
    setEditingLine(null);
    try {
      const rows = await readFile(file);
      if (rows.length === 0) throw new Error('The file is empty.');
      // Title lines above the column names (company name, "price list as at …") are skipped.
      const h = findHeaderRow(rows);
      const header = rows[h].map((c) => String(c ?? '').trim());
      const data = rows.slice(h + 1);
      if (data.length === 0) throw new Error('The file has a header row but no data rows.');
      if (data.length > MAX_IMPORT_ROWS) throw new Error(`The file has ${data.length.toLocaleString()} rows — import at most ${MAX_IMPORT_ROWS.toLocaleString()} at a time.`);
      setSheet({ fileName: file.name, header, rows: data, headerLine: h + 1 });
      const guessed = mapHeaders(header).map;
      setColumnMap(mode === 'price' ? onlyPriceFields(guessed) : guessed);
    } catch (e) {
      setReadError(e instanceof Error ? e.message : 'Could not read the file.');
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    if (m === 'price') setOpts((o) => ({ ...o, existing: 'update' }));
    if (sheet) setColumnMap(m === 'price' ? onlyPriceFields(columnMap) : mapHeaders(sheet.header).map);
  };

  /** Point a file column at a field (or nothing); a field is read from one column only. */
  const mapColumn = (index: number, key: ImportKey | '') =>
    setColumnMap((m) => {
      const next: ColumnMap = {};
      for (const [k, v] of Object.entries(m) as [ImportKey, number][]) if (v !== index && k !== key) next[k] = v;
      if (key) next[key] = index;
      return next;
    });

  /**
   * Save this price list update (the record, before any part changes), then send the rows in batches of
   * IMPORT_BATCH_ROWS (each batch all-or-nothing), stopping at the first failed batch. True when every row was saved.
   */
  const sendRows = async (all: SendRow[], sendFields: ImportKey[], sendOpts: ImportOptions, columnsText: string): Promise<boolean> => {
    if (!sheet || all.length === 0) return false;
    setProgress({ done: 0, total: all.length });
    let done = 0;
    let importId: number | undefined;
    const finish = (status: 'Done' | 'Incomplete') => (importId ? finishPriceListImport(importId, status).catch(() => null) : null);
    try {
      const started = await startPriceListImport({ fileName: sheet.fileName, columns: columnsText });
      if (!started.ok) {
        toast(started.error + ' Nothing was imported.', 'error');
        return false;
      }
      importId = started.id;
      for (let i = 0; i < all.length; i += IMPORT_BATCH_ROWS) {
        const batch = all.slice(i, i + IMPORT_BATCH_ROWS);
        const res = await importParts(
          batch.map((c) => Object.fromEntries(sendFields.map((k) => [k, c.row[k] ?? null]))),
          sendOpts,
          batch[0].line,
          sendFields,
          importId,
        );
        if (!res.ok) {
          await finish('Incomplete');
          const saved = done
            ? ` Rows up to ${all[done - 1].line} were already saved; row ${all[done].line} onwards was not — import only the remaining rows.`
            : ' Nothing was changed.';
          toast(res.error + saved, 'error');
          if (done) router.refresh();
          return false;
        }
        done += batch.length;
        setProgress({ done, total: all.length });
      }
      await finish('Done');
      return true;
    } catch {
      await finish('Incomplete');
      toast(
        done
          ? `Connection lost after ${done.toLocaleString()} of ${all.length.toLocaleString()} rows (up to row ${all[done - 1].line}). Import only the remaining rows.`
          : 'Request failed. Is the server running?',
        'error',
      );
      if (done) router.refresh();
      return false;
    } finally {
      setProgress(null);
    }
  };

  const sample = sheet?.rows.find((r) => r.some((c) => String(c ?? '').trim() !== ''));

  /** Apply what the review confirmed (price list update or full import): one save, sent in batches. */
  const applyPlan = async (plan: PriceListPlan) => {
    const ok = await sendRows(plan.rows, plan.fields, plan.opts ?? { existing: 'update', stockMode: 'replace' }, plan.columnsText);
    if (!ok) return;
    toast(`${mode === 'price' ? 'Price list updated' : 'Import complete'}: ${plan.summary}`);
    router.refresh();
    onClose();
  };

  /** The preview's row editing (both reviews use it). */
  const editingProps = (labels: Partial<Record<ImportKey, string>> | undefined) => ({
    line: editingLine,
    fields: editFields(labels),
    valuesOf,
    start: setEditingLine,
    save: saveRow,
    cancel: () => setEditingLine(null),
    remove: removeRow,
    removeMany: (lines: number[]) => {
      setRemoved((r) => new Set([...r, ...lines]));
      setEditingLine(null);
    },
  });


  return (
    <div className="space-y-4 p-6">
      {/* What this import does — details behind the (i) */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {(
          [
            [
              'price',
              'Price list update',
              <>
                Reads <strong>Part Number → New Price</strong> only from the Excel / CSV file: matched parts get the new selling price (nothing else
                changes). Title lines above the column names are skipped. You then review three lists — <strong>Matched</strong>,{' '}
                <strong>Not in Inventory</strong> (skip or add as new parts) and <strong>Problems</strong> (skipped, never blocking) — and apply everything in one
                confirmation.
              </>,
            ],
            [
              'full',
              'Full import',
              <>
                Any columns, any order — only <strong>SKU</strong> is required. A file with <strong>SKU + Selling Price</strong> updates only prices;{' '}
                <strong>SKU + Stock Qty</strong> only stock. Other details stay as they are. New SKUs are listed under New Items; fields the file doesn&apos;t
                have get defaults (Category “Other”, prices Rs. 0, Stock 0, Min Stock 5).
              </>,
            ],
          ] as const
        ).map(([m, title, desc]) => (
          <label
            key={m}
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs ${mode === m ? 'border-blue-400 bg-blue-50/60 ring-1 ring-blue-400' : 'border-slate-200 hover:bg-slate-50'}`}
          >
            <input type="radio" name="import-mode" checked={mode === m} disabled={pending} onChange={() => switchMode(m)} />
            <span className="font-semibold text-slate-800">{title}</span>
            <InfoTip width="max-w-sm">{desc}</InfoTip>
            {m === 'full' && mode === 'full' && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  downloadCsv('inventory-import-template.csv', TEMPLATE_ROWS);
                }}
                className="ml-auto inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
                title="Download template"
              >
                <Download className="h-3.5 w-3.5" /> Template
              </button>
            )}
          </label>
        ))}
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
        <p className="text-xs text-slate-500">
          .csv or .xlsx • first sheet is used • up to {MAX_IMPORT_ROWS.toLocaleString()} rows
          {sheet && sheet.headerLine > 1 ? ` • column names found on row ${sheet.headerLine}` : ''}
        </p>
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
                <span className="font-semibold text-rose-700">Pick the column that holds the {mode === 'price' ? 'Part Number' : 'SKU'}.</span>
              ) : mode === 'price' ? (
                columnMap.sellingPrice === undefined ? (
                  <span className="font-semibold text-rose-700">Pick the column that holds the New Price (e.g. NEW MRP).</span>
                ) : (
                  <>
                    Updates the <strong className="text-slate-800">Selling Price</strong> of matching parts — nothing else
                    {columnMap.name !== undefined ? ' (Description only names new parts)' : ''}
                  </>
                )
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
                          {IMPORT_COLUMNS.filter((c) => mode === 'full' || PRICE_FIELDS.includes(c.key)).map((c) => (
                            <option key={c.key} value={c.key}>
                              {mode === 'price' ? PRICE_LABEL[c.key] : c.label}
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

      {(removed.size > 0 || editedCount > 0) && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50/50 px-3 py-2 text-xs text-slate-700">
          <span>
            Changed in this preview:{' '}
            {[removed.size && `${removed.size.toLocaleString()} row${removed.size === 1 ? '' : 's'} removed`, editedCount && `${editedCount.toLocaleString()} edited`]
              .filter(Boolean)
              .join(', ')}{' '}
            — the file itself is not changed.
          </span>
          {removed.size > 0 && (
            <button type="button" disabled={pending} onClick={() => setRemoved(new Set())} className="font-semibold text-blue-700 hover:underline">
              Restore removed rows
            </button>
          )}
          {editedCount > 0 && (
            <button type="button" disabled={pending} onClick={() => setEdits({})} className="font-semibold text-blue-700 hover:underline">
              Undo edits
            </button>
          )}
        </div>
      )}

      {/* Price list update: Matched / Not in Inventory / Problems, then one confirmation */}
      {mode === 'price' && planned && columnMap.sellingPrice !== undefined && (
        <PriceListPreview
          key={`${sheet?.fileName}-${columnMap.sku}-${columnMap.sellingPrice}-${columnMap.name}`}
          rows={planned}
          hasDescription={columnMap.name !== undefined}
          categories={categories}
          pending={pending}
          progress={progress}
          onApply={(plan) => void applyPlan(plan)}
          onCancel={onClose}
          editing={editingProps(PRICE_LABEL)}
        />
      )}

      {/* Full import: Existing parts / New Items / Problems, then one confirmation */}
      {mode === 'full' && planned && (
        <FullImportPreview
          key={`${sheet?.fileName}-${fields.join(',')}`}
          rows={planned}
          fields={fields}
          opts={opts}
          setOpts={setOpts}
          editing={editingProps(undefined)}
          pending={pending}
          progress={progress}
          onApply={(plan) => void applyPlan(plan)}
          onCancel={onClose}
        />
      )}

      {/* Before there is anything to review */}
      {!(planned && (mode === 'full' || columnMap.sellingPrice !== undefined)) && (
        <div className="flex flex-col-reverse justify-between gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:items-center">
          <p className="text-xs text-slate-500">
            {mode === 'price'
              ? 'Choose the price list file, then match its Part Number and New Price columns.'
              : 'Choose a CSV or Excel file, then match its columns (SKU is required).'}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={pending} className={btn('secondary')}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}



function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
      <p>{children}</p>
    </div>
  );
}


