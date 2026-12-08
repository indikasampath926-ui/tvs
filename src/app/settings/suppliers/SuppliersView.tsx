'use client';

import { useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { addSupplier, deleteSupplier, updateSupplier } from '@/actions/suppliers';
import { EmptyRow, btn, cardCls, inputCls, theadRowCls, useAction } from '@/components/ui';
import type { Supplier } from '@/lib/types';
import { useCan } from '@/components/Permissions';

type Draft = { name: string; phone: string; address: string };
const empty: Draft = { name: '', phone: '', address: '' };

export function SuppliersView({ suppliers }: { suppliers: Supplier[] }) {
  const [draft, setDraft] = useState<Draft>(empty);
  const [editId, setEditId] = useState<number | null>(null);
  const [edit, setEdit] = useState<Draft>(empty);
  const { pending, run } = useAction();
  const can = useCan();

  const saveEdit = () =>
    editId !== null &&
    edit.name.trim() &&
    run(
      () => updateSupplier(editId, edit),
      () => setEditId(null),
    );
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') saveEdit();
    if (e.key === 'Escape') setEditId(null);
  };

  return (
    <>
      {can('settings', 'add') && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.name.trim())
              run(
                () => addSupplier(draft),
                () => setDraft(empty),
              );
          }}
          className={`${cardCls} grid grid-cols-1 gap-3 p-4 sm:grid-cols-[1fr_160px_1fr_auto]`}
        >
          <input
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            maxLength={120}
            placeholder="Supplier name *"
            className={inputCls}
          />
          <input value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} maxLength={20} placeholder="Phone" className={inputCls} />
          <input
            value={draft.address}
            onChange={(e) => setDraft({ ...draft, address: e.target.value })}
            maxLength={255}
            placeholder="Address"
            className={inputCls}
          />
          <button type="submit" disabled={pending || !draft.name.trim()} className={`${btn('primary')} shrink-0`}>
            <Plus className="h-4 w-4" /> Add Supplier
          </button>
        </form>
      )}

      <div className={`${cardCls} overflow-hidden`}>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className={theadRowCls}>
              <th className="px-4 py-3">Supplier ({suppliers.length})</th>
              <th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">Address</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {suppliers.length === 0 && <EmptyRow colSpan={4}>No suppliers yet — add one above.</EmptyRow>}
            {suppliers.map((s) =>
              editId === s.id ? (
                <tr key={s.id} className="bg-blue-50/40">
                  <td className="px-4 py-2">
                    <input
                      autoFocus
                      value={edit.name}
                      maxLength={120}
                      onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                      onKeyDown={keys}
                      className={`${inputCls} py-1.5`}
                    />
                  </td>
                  <td className="px-4 py-2">
                    <input
                      value={edit.phone}
                      maxLength={20}
                      onChange={(e) => setEdit({ ...edit, phone: e.target.value })}
                      onKeyDown={keys}
                      className={`${inputCls} py-1.5`}
                    />
                  </td>
                  <td className="px-4 py-2">
                    <input
                      value={edit.address}
                      maxLength={255}
                      onChange={(e) => setEdit({ ...edit, address: e.target.value })}
                      onKeyDown={keys}
                      className={`${inputCls} py-1.5`}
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
                <tr key={s.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-medium text-slate-800">{s.name}</td>
                  <td className="px-4 py-2.5 text-slate-600">{s.phone || '—'}</td>
                  <td className="px-4 py-2.5 text-slate-600">{s.address || '—'}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex justify-end gap-1">
                      {can('settings', 'edit') && (
                        <button
                          type="button"
                          title="Edit"
                          onClick={() => {
                            setEditId(s.id);
                            setEdit({ name: s.name, phone: s.phone ?? '', address: s.address ?? '' });
                          }}
                          className={btn('secondary', 'sm')}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {can('settings', 'delete') && (
                        <button
                          type="button"
                          title="Delete"
                          disabled={pending}
                          onClick={() => confirm(`Delete supplier "${s.name}"?`) && run(() => deleteSupplier(s.id))}
                          className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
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
