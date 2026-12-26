'use client';

import { useState } from 'react';
import { Check, Pencil, Trash2, X } from 'lucide-react';
import { btn } from '@/components/ui';
import type { ImportKey } from '@/lib/inventory-import';

/** One field that can be changed in the import preview (only the columns being imported). */
export type EditField = { key: ImportKey; label: string };
export type RowValues = Partial<Record<ImportKey, string>>;

const NUMERIC = new Set<ImportKey>(['costPrice', 'sellingPrice', 'stock', 'minStock']);

/** Edit + Remove buttons for one preview row. Removing only takes the row out of this import — nothing in inventory is deleted. */
export function RowActions({ onEdit, onRemove, disabled, editing }: { onEdit: () => void; onRemove: () => void; disabled?: boolean; editing?: boolean }) {
  return (
    <span className="inline-flex gap-1 whitespace-nowrap">
      <button
        type="button"
        onClick={onEdit}
        disabled={disabled || editing}
        className={`${btn('secondary', 'sm')} px-1.5`}
        title="Edit this row before importing"
        aria-label="Edit row"
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        className={`${btn('secondary', 'sm')} px-1.5 text-rose-600 hover:bg-rose-50 hover:text-rose-700`}
        title="Remove this row from the import (inventory is not changed)"
        aria-label="Remove row from import"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

/** The inline editor shown as an extra table row under the row being edited. */
export function RowEditor({
  line,
  fields,
  initial,
  colSpan,
  onSave,
  onCancel,
}: {
  line: number;
  fields: EditField[];
  initial: RowValues;
  colSpan: number;
  onSave: (values: RowValues) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<RowValues>(initial);
  const save = () => onSave(Object.fromEntries(fields.map((f) => [f.key, (values[f.key] ?? '').trim()])) as RowValues);
  return (
    <tr className="bg-blue-50/60">
      <td colSpan={colSpan} className="px-2 py-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onCancel();
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <span className="self-center text-[11px] font-semibold text-slate-500">Row {line}</span>
          {fields.map((f, i) => (
            <label key={f.key} className={`block ${f.key === 'name' ? 'min-w-56 flex-1' : 'w-36'}`}>
              <span className="mb-0.5 block text-[10px] font-medium text-slate-500">{f.label}</span>
              <input
                autoFocus={i === 0}
                value={values[f.key] ?? ''}
                inputMode={NUMERIC.has(f.key) ? 'decimal' : undefined}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                className={`w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs ${NUMERIC.has(f.key) ? 'text-right' : ''} ${f.key === 'sku' ? 'font-mono' : ''}`}
              />
            </label>
          ))}
          <button type="submit" className={btn('primary', 'sm')}>
            <Check className="h-3.5 w-3.5" /> Apply
          </button>
          <button type="button" onClick={onCancel} className={btn('secondary', 'sm')}>
            <X className="h-3.5 w-3.5" /> Cancel
          </button>
          <span className="w-full text-[10px] text-slate-500">Changes this import only (the file itself is not changed). The row is checked again when you apply.</span>
        </form>
      </td>
    </tr>
  );
}
