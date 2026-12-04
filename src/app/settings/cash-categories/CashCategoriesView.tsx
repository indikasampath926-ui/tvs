'use client';

import { useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { addCashCategory, deleteCashCategory, updateCashCategory } from '@/actions/cash-categories';
import { Badge, EmptyRow, btn, cardCls, inputCls, theadRowCls, useAction } from '@/components/ui';
import type { CashCategory } from '@/lib/types';

type Draft = { name: string; flow: 'in' | 'out'; isExpense: boolean; canBeDue: boolean };
const empty: Draft = { name: '', flow: 'out', isExpense: false, canBeDue: false };

/** Direction + the two switches, shared by the add row and the edit row. */
function DraftFields({ d, set }: { d: Draft; set: (d: Draft) => void }) {
  const out = d.flow === 'out';
  return (
    <>
      <select value={d.flow} onChange={(e) => set({ ...d, flow: e.target.value as 'in' | 'out' })} className={`${inputCls} py-1.5 text-xs`}>
        <option value="out">Cash Out</option>
        <option value="in">Cash In</option>
      </select>
      <label className={`flex items-center gap-1.5 text-xs whitespace-nowrap ${out ? 'text-slate-700' : 'text-slate-300'}`}>
        <input type="checkbox" disabled={!out} checked={out && d.isExpense} onChange={(e) => set({ ...d, isExpense: e.target.checked })} className="h-4 w-4 accent-rose-600" />
        Counts as expense
      </label>
      <label className={`flex items-center gap-1.5 text-xs whitespace-nowrap ${out ? 'text-slate-700' : 'text-slate-300'}`}>
        <input type="checkbox" disabled={!out} checked={out && d.canBeDue} onChange={(e) => set({ ...d, canBeDue: e.target.checked })} className="h-4 w-4 accent-amber-600" />
        Can be due (pay later)
      </label>
    </>
  );
}

export function CashCategoriesView({ categories }: { categories: CashCategory[] }) {
  const [draft, setDraft] = useState<Draft>(empty);
  const [editId, setEditId] = useState<number | null>(null);
  const [edit, setEdit] = useState<Draft>(empty);
  const { pending, run } = useAction();

  const saveEdit = () => editId !== null && edit.name.trim() && run(() => updateCashCategory(editId, edit), () => setEditId(null));

  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.name.trim()) run(() => addCashCategory(draft), () => setDraft(empty));
        }}
        className={`${cardCls} flex flex-col gap-3 p-4 lg:flex-row lg:items-center`}
      >
        <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={40} placeholder="New category, e.g. Fuel, Owner Drawing" className={`${inputCls} lg:max-w-xs`} />
        <div className="flex flex-wrap items-center gap-3">
          <DraftFields d={draft} set={setDraft} />
        </div>
        <button type="submit" disabled={pending || !draft.name.trim()} className={`${btn('primary')} shrink-0 lg:ml-auto`}>
          <Plus className="h-4 w-4" /> Add Category
        </button>
      </form>

      <div className={`${cardCls} overflow-hidden`}>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className={theadRowCls}>
              <th className="px-4 py-3">Petty Cash Category ({categories.length})</th>
              <th className="px-4 py-3">Direction</th>
              <th className="px-4 py-3">Expense</th>
              <th className="px-4 py-3">Can be due</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {categories.length === 0 && <EmptyRow colSpan={5}>No categories yet — add one above.</EmptyRow>}
            {categories.map((c) =>
              editId === c.id ? (
                <tr key={c.id} className="bg-blue-50/40">
                  <td className="px-4 py-2">
                    <input
                      autoFocus
                      value={edit.name}
                      maxLength={40}
                      onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveEdit();
                        if (e.key === 'Escape') setEditId(null);
                      }}
                      className={`${inputCls} py-1.5`}
                    />
                  </td>
                  <td colSpan={3} className="px-4 py-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <DraftFields d={edit} set={setEdit} />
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
                    <Badge cls={c.flow === 'in' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-600'}>
                      {c.flow === 'in' ? 'Cash In' : 'Cash Out'}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 text-xs">{c.isExpense ? <span className="font-semibold text-rose-600">Yes</span> : <span className="text-slate-400">No</span>}</td>
                  <td className="px-4 py-2.5 text-xs">{c.canBeDue ? <span className="font-semibold text-amber-700">Yes</span> : <span className="text-slate-400">No</span>}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        title="Edit"
                        onClick={() => {
                          setEditId(c.id);
                          setEdit({ name: c.name, flow: c.flow, isExpense: c.isExpense, canBeDue: c.canBeDue });
                        }}
                        className={btn('secondary', 'sm')}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Delete"
                        disabled={pending}
                        onClick={() => confirm(`Delete category "${c.name}"?`) && run(() => deleteCashCategory(c.id))}
                        className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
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
