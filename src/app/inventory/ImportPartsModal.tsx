'use client';

import { useMemo, useRef, useState } from 'react';
import { CircleAlert, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { importParts, type ImportOptions } from '@/actions/inventory';
import { Modal, btn, useAction } from '@/components/ui';
import { downloadCsv, parseCsv } from '@/lib/csv';
import { formatLKR } from '@/lib/format';
import { IMPORT_COLUMNS, MAX_IMPORT_ROWS, TEMPLATE_ROWS, checkSheet, type CheckedRow } from '@/lib/inventory-import';
import type { Part } from '@/lib/types';

type Parsed = { fileName: string; checked: CheckedRow[]; missing: string[] };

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

function ImportForm({ onClose, parts }: { onClose: () => void; parts: Part[] }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [opts, setOpts] = useState<ImportOptions>({ existing: 'update', stockMode: 'replace' });
  const [showOnlyErrors, setShowOnlyErrors] = useState(false);
  const { pending, run } = useAction();

  const existingSkus = useMemo(() => new Set(parts.map((p) => p.sku.toUpperCase())), [parts]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setReadError(null);
    setParsed(null);
    try {
      const rows = await readFile(file);
      const { checked, missing } = checkSheet(rows);
      if (!missing.length && checked.length === 0) throw new Error('The file has a header row but no data rows.');
      if (checked.length > MAX_IMPORT_ROWS) throw new Error(`The file has ${checked.length} rows — import at most ${MAX_IMPORT_ROWS} at a time.`);
      setParsed({ fileName: file.name, checked, missing });
    } catch (e) {
      setReadError(e instanceof Error ? e.message : 'Could not read the file.');
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const stats = useMemo(() => {
    if (!parsed) return null;
    const valid = parsed.checked.filter((r) => r.errors.length === 0);
    const isNew = valid.filter((r) => !existingSkus.has(r.row.sku)).length;
    return { total: parsed.checked.length, invalid: parsed.checked.length - valid.length, isNew, isExisting: valid.length - isNew };
  }, [parsed, existingSkus]);

  const visible = parsed ? (showOnlyErrors ? parsed.checked.filter((r) => r.errors.length) : parsed.checked) : [];
  const canImport = !!stats && stats.total > 0 && stats.invalid === 0 && (opts.existing === 'update' || stats.isNew > 0);
  const willWrite = stats ? stats.isNew + (opts.existing === 'update' ? stats.isExisting : 0) : 0;

  return (
    <div className="space-y-4 p-6">
      {/* Step 1: template + file picker */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between">
        <p>
          Columns: {IMPORT_COLUMNS.map((c) => (
            <span key={c.key} className="mr-1">
              <strong className={c.required ? 'text-slate-900' : 'text-slate-500'}>{c.label}</strong>
              {c.required ? '*' : ''}
            </span>
          ))}
          <span className="block text-slate-500">
            Header names are flexible (e.g. “Item No”, “Qty”, “Price”). Missing Category → “Other”, Stock → 0, Min Stock → 5.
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
        <p className="text-sm font-medium text-slate-800">{reading ? 'Reading file…' : parsed ? `${parsed.fileName} — choose another file` : 'Drop a CSV or Excel file here, or click to browse'}</p>
        <p className="text-xs text-slate-500">.csv or .xlsx • first sheet is used • up to {MAX_IMPORT_ROWS.toLocaleString()} rows</p>
        <input ref={inputRef} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(e) => handleFile(e.target.files?.[0])} />
      </div>

      {readError && <ErrorBox>{readError}</ErrorBox>}
      {parsed && parsed.missing.length > 0 && (
        <ErrorBox>
          Required column(s) not found in the header row: <strong>{parsed.missing.join(', ')}</strong>. Check the first row of the file or use the template.
        </ErrorBox>
      )}

      {/* Step 2: preview */}
      {parsed && stats && parsed.missing.length === 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Stat cls="bg-slate-100 text-slate-700">{stats.total} rows</Stat>
            <Stat cls="bg-emerald-50 text-emerald-700">{stats.isNew} new</Stat>
            <Stat cls="bg-blue-50 text-blue-700">{stats.isExisting} already in inventory</Stat>
            {stats.invalid > 0 && <Stat cls="bg-rose-50 text-rose-700">{stats.invalid} with errors</Stat>}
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
                  <th className="px-2 py-2">SKU</th>
                  <th className="px-2 py-2">Part Name</th>
                  <th className="px-2 py-2">Category</th>
                  <th className="px-2 py-2 text-right">Cost</th>
                  <th className="px-2 py-2 text-right">Selling</th>
                  <th className="px-2 py-2 text-right">Stock</th>
                  <th className="px-2 py-2 text-right">Min</th>
                  <th className="px-2 py-2">Warranty</th>
                  <th className="px-2 py-2">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.slice(0, 500).map(({ line, row, errors }) => {
                  const exists = existingSkus.has(row.sku);
                  return (
                    <tr key={line} className={errors.length ? 'bg-rose-50/60' : ''}>
                      <td className="px-2 py-1.5 text-slate-400">{line}</td>
                      <td className="px-2 py-1.5 font-mono">{row.sku || '—'}</td>
                      <td className="max-w-64 truncate px-2 py-1.5 text-slate-800" title={row.name}>
                        {row.name || '—'}
                      </td>
                      <td className="px-2 py-1.5 text-slate-600">{row.category}</td>
                      <td className="px-2 py-1.5 text-right whitespace-nowrap">{formatLKR(row.costPrice)}</td>
                      <td className="px-2 py-1.5 text-right whitespace-nowrap">{formatLKR(row.sellingPrice)}</td>
                      <td className="px-2 py-1.5 text-right">{row.stock}</td>
                      <td className="px-2 py-1.5 text-right">{row.minStock}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap text-slate-600">{row.warranty || "—"}</td>
                      <td className="px-2 py-1.5">
                        {errors.length ? (
                          <span className="text-rose-700">{errors.join('; ')}</span>
                        ) : exists ? (
                          <span className="text-blue-700">{opts.existing === 'update' ? 'Update' : 'Skip'}</span>
                        ) : (
                          <span className="text-emerald-700">New</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {visible.length > 500 && <p className="p-2 text-center text-[11px] text-slate-400">Showing first 500 of {visible.length} rows.</p>}
          </div>

          {/* Step 3: options */}
          {stats.isExisting > 0 && (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 p-3 text-xs sm:grid-cols-2">
              <fieldset>
                <legend className="mb-1 font-semibold text-slate-700">SKUs already in inventory ({stats.isExisting})</legend>
                <Radio checked={opts.existing === 'update'} onChange={() => setOpts({ ...opts, existing: 'update' })} label="Update them with the file's values" />
                <Radio checked={opts.existing === 'skip'} onChange={() => setOpts({ ...opts, existing: 'skip' })} label="Skip them (only add new parts)" />
              </fieldset>
              {opts.existing === 'update' && (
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
            ? 'Fix the highlighted rows in your file and choose it again — nothing is imported until every row is valid.'
            : 'The import is all-or-nothing: if anything fails, no parts are changed.'}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn('secondary')}>
            Cancel
          </button>
          <button
            type="button"
            disabled={!canImport || pending}
            onClick={() => parsed && run(() => importParts(parsed.checked.map((c) => c.row), opts), onClose)}
            className={btn('primary')}
          >
            <Upload className="h-4 w-4" />
            {pending ? 'Importing…' : canImport ? `Import ${willWrite} part${willWrite === 1 ? '' : 's'}` : 'Import'}
          </button>
        </div>
      </div>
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
