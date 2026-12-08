'use client';

import { useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { addServiceCategory, deleteServiceCategory, renameServiceCategory } from '@/actions/service-categories';
import { EmptyRow, btn, cardCls, inputCls, theadRowCls, useAction } from '@/components/ui';
import type { ServiceCategory } from '@/lib/types';
import { useCan } from '@/components/Permissions';

export function ServiceCategoriesView({ categories }: { categories: ServiceCategory[] }) {
  const [newName, setNewName] = useState('');
  const [editId, setEditId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const { pending, run } = useAction();
  const can = useCan();

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    run(
      () => addServiceCategory(newName),
      () => setNewName(''),
    );
  };

  const saveEdit = () => {
    if (editId === null || !editName.trim()) return;
    run(
      () => renameServiceCategory(editId, editName),
      () => setEditId(null),
    );
  };

  return (
    <>
      {can('settings', 'add') && (
        <form onSubmit={add} className={`${cardCls} flex flex-col gap-3 p-4 sm:flex-row sm:items-center`}>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New service type, e.g. Headlight Repair"
            maxLength={100}
            className={`${inputCls} sm:max-w-md`}
          />
          <button type="submit" disabled={pending || !newName.trim()} className={`${btn('primary')} shrink-0`}>
            <Plus className="h-4 w-4" /> Add Service Type
          </button>
        </form>
      )}

      <div className={`${cardCls} overflow-hidden`}>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className={theadRowCls}>
              <th className="px-4 py-3">Service Type ({categories.length})</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {categories.length === 0 && <EmptyRow colSpan={2}>No service types yet — add one above.</EmptyRow>}
            {categories.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50/70">
                <td className="px-4 py-2.5">
                  {editId === c.id ? (
                    <input
                      autoFocus
                      value={editName}
                      maxLength={100}
                      onChange={(e) => setEditName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveEdit();
                        if (e.key === 'Escape') setEditId(null);
                      }}
                      className={`${inputCls} py-1.5`}
                    />
                  ) : (
                    <span className="font-medium text-slate-800">{c.name}</span>
                  )}
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex justify-end gap-1">
                    {editId === c.id ? (
                      <>
                        <button type="button" title="Save" disabled={pending} onClick={saveEdit} className={btn('primary', 'sm')}>
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" title="Cancel" onClick={() => setEditId(null)} className={btn('secondary', 'sm')}>
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        {can('settings', 'edit') && (
                          <button
                            type="button"
                            title="Rename"
                            onClick={() => {
                              setEditId(c.id);
                              setEditName(c.name);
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
                            onClick={() => confirm(`Delete "${c.name}"? Existing job cards are not changed.`) && run(() => deleteServiceCategory(c.id))}
                            className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
