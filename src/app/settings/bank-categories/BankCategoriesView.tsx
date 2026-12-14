'use client';

import { useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { addBankCategory, deleteBankCategory, updateBankCategory } from '@/actions/bank-categories';
import { useCan } from '@/components/Permissions';
import { EmptyRow, btn, cardCls, inputCls, theadRowCls, useAction } from '@/components/ui';
import type { BankCategory } from '@/lib/types';

/** Settings → Bank Categories: the withdrawal categories offered in the Bank Ledger entry form. */
export function BankCategoriesView({ categories }: { categories: BankCategory[] }) {
  const [name, setName] = useState('');
  const [editId, setEditId] = useState<number | null>(null);
  const [edit, setEdit] = useState('');
  const { pending, run } = useAction();
  const can = useCan();

  const saveEdit = () =>
    editId !== null &&
    edit.trim() &&
    run(
      () => updateBankCategory(editId, edit),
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
                () => addBankCategory(name),
                () => setName(''),
              );
          }}
          className={`${cardCls} flex flex-col gap-3 p-4 sm:flex-row sm:items-center`}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            placeholder="New withdrawal category, e.g. Loan Payment, Bank Charges"
            className={`${inputCls} sm:max-w-md`}
          />
          <button type="submit" disabled={pending || !name.trim()} className={`${btn('primary')} shrink-0 sm:ml-auto`}>
            <Plus className="h-4 w-4" /> Add Category
          </button>
        </form>
      )}

      <div className={`${cardCls} overflow-hidden`}>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className={theadRowCls}>
              <th className="px-4 py-3">Bank Ledger Withdrawal Category ({categories.length})</th>
              <th className="px-4 py-3">Withdrawals</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {categories.length === 0 && (
              <EmptyRow colSpan={3}>No withdrawal categories yet — add one above. Until then, withdrawals are saved without a category.</EmptyRow>
            )}
            {categories.map((c) =>
              editId === c.id ? (
                <tr key={c.id} className="bg-blue-50/40">
                  <td className="px-4 py-2" colSpan={2}>
                    <input
                      autoFocus
                      value={edit}
                      maxLength={60}
                      onChange={(e) => setEdit(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveEdit();
                        if (e.key === 'Escape') setEditId(null);
                      }}
                      className={`${inputCls} py-1.5 sm:max-w-md`}
                    />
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
                  <td className="px-4 py-2.5 text-xs text-slate-500">{c.used ? `${c.used} withdrawal${c.used === 1 ? '' : 's'}` : 'Not used yet'}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex justify-end gap-1">
                      {can('settings', 'edit') && (
                        <button
                          type="button"
                          title="Rename"
                          onClick={() => {
                            setEditId(c.id);
                            setEdit(c.name);
                          }}
                          className={btn('secondary', 'sm')}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {can('settings', 'delete') && (
                        <button
                          type="button"
                          title={c.used ? 'Used by withdrawals — rename it instead' : 'Delete'}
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
