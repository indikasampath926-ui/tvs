'use client';

import { useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { addBankCategory, deleteBankCategory, updateBankCategory } from '@/actions/bank-categories';
import { useCan } from '@/components/Permissions';
import { Badge, EmptyRow, btn, cardCls, inputCls, theadRowCls, useAction } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { BANK_CATEGORY_KINDS, BANK_CATEGORY_KIND_LABELS, affectsProfit, type BankCategory, type BankCategoryKind } from '@/lib/types';

const KIND_CLS: Record<BankCategoryKind, string> = {
  income: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  expense: 'border-rose-200 bg-rose-50 text-rose-700',
  drawings: 'border-amber-200 bg-amber-50 text-amber-700',
};
const KIND_HINT: Record<BankCategoryKind, string> = {
  income: 'Deposits — counted as income in net profit',
  expense: 'Withdrawals — counted as expenses in net profit',
  drawings: 'Withdrawals — the owner taking money out; not an expense, not in net profit',
};

function KindSelect({ value, onChange }: { value: BankCategoryKind; onChange: (k: BankCategoryKind) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as BankCategoryKind)} title={KIND_HINT[value]} className={`${inputCls} py-1.5 sm:w-48`}>
      {BANK_CATEGORY_KINDS.map((k) => (
        <option key={k} value={k}>
          {BANK_CATEGORY_KIND_LABELS[k]}
        </option>
      ))}
    </select>
  );
}

/** Settings → Bank Categories: income / expense / owner drawings categories for Bank Ledger entries. */
export function BankCategoriesView({ categories }: { categories: BankCategory[] }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<BankCategoryKind>('expense');
  const [editId, setEditId] = useState<number | null>(null);
  const [edit, setEdit] = useState<{ name: string; kind: BankCategoryKind }>({ name: '', kind: 'expense' });
  const { pending, run } = useAction();
  const can = useCan();

  const saveEdit = () =>
    editId !== null &&
    edit.name.trim() &&
    run(
      () => updateBankCategory(editId, edit.name, edit.kind),
      () => setEditId(null),
    );

  return (
    <>
      {can('settings', 'add') && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim())
              run(
                () => addBankCategory(name, kind),
                () => setName(''),
              );
          }}
          className={`${cardCls} p-4`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              placeholder="New category, e.g. Loan Payment, Rent, Owner Drawings"
              className={`${inputCls} sm:max-w-md`}
            />
            <KindSelect value={kind} onChange={setKind} />
            <InfoTip>{KIND_HINT[kind]}.</InfoTip>
            <button type="submit" disabled={pending || !name.trim()} className={`${btn('primary')} shrink-0 sm:ml-auto`}>
              <Plus className="h-4 w-4" /> Add Category
            </button>
          </div>
        </form>
      )}

      <div className={`${cardCls} overflow-hidden`}>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className={theadRowCls}>
              <th className="px-4 py-3">Bank Ledger Category ({categories.length})</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Used on</th>
              <th className="px-4 py-3">Affects profit</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {categories.length === 0 && <EmptyRow colSpan={5}>No categories yet — add one above. Until then, entries are saved without a category.</EmptyRow>}
            {categories.map((c) =>
              editId === c.id ? (
                <tr key={c.id} className="bg-blue-50/40">
                  <td className="px-4 py-2">
                    <input
                      autoFocus
                      value={edit.name}
                      maxLength={60}
                      onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveEdit();
                        if (e.key === 'Escape') setEditId(null);
                      }}
                      className={`${inputCls} py-1.5`}
                    />
                  </td>
                  <td colSpan={3} className="px-4 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <KindSelect value={edit.kind} onChange={(k) => setEdit({ ...edit, kind: k })} />
                      <span className="text-[11px] text-slate-500">{KIND_HINT[edit.kind]}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex justify-end gap-1">
                      <button type="button" title="Save" disabled={pending} onClick={saveEdit} className={btn('primary', 'sm')}>
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" title="Cancel" onClick={() => setEditId(null)} className={btn('secondary', 'sm')}>
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-medium text-slate-800">{c.name}</td>
                  <td className="px-4 py-2.5">
                    <Badge cls={KIND_CLS[c.kind]}>{BANK_CATEGORY_KIND_LABELS[c.kind]}</Badge>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">
                    {c.kind === 'income' ? 'Deposits' : 'Withdrawals'}
                    {c.used ? ` • ${c.used} entr${c.used === 1 ? 'y' : 'ies'}` : ' • not used yet'}
                  </td>
                  <td className="px-4 py-2.5 text-xs">
                    {affectsProfit(c.kind) ? <span className="font-semibold text-slate-700">Yes</span> : <span className="text-slate-400">No</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex justify-end gap-1">
                      {can('settings', 'edit') && (
                        <button
                          type="button"
                          title="Edit"
                          onClick={() => {
                            setEditId(c.id);
                            setEdit({ name: c.name, kind: c.kind });
                          }}
                          className={btn('secondary', 'sm')}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {can('settings', 'delete') && (
                        <button
                          type="button"
                          title={c.used ? 'Used by entries — rename it instead' : 'Delete'}
                          disabled={pending || c.used > 0}
                          onClick={() => confirm(`Delete category "${c.name}"?`) && run(() => deleteBankCategory(c.id))}
                          className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 disabled:opacity-30 disabled:hover:bg-transparent"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
