'use client';

import { useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { addBikeModel, deleteBikeModel, updateBikeModel } from '@/actions/bike-models';
import { FuelBadge } from '@/components/BikeModelSelect';
import { EmptyRow, btn, cardCls, inputCls, theadRowCls, useAction } from '@/components/ui';
import type { FuelType } from '@/lib/types';
import { useCan } from '@/components/Permissions';

type Model = { id: number; name: string; fuelType: FuelType | null; bikes: number };

/** Petrol / EV — one of the two (click again to clear). */
function FuelPick({ value, onChange }: { value: FuelType | ''; onChange: (v: FuelType | '') => void }) {
  return (
    <div className="flex items-center gap-3 text-sm whitespace-nowrap">
      {(['Petrol', 'EV'] as const).map((f) => (
        <label key={f} className="flex cursor-pointer items-center gap-1.5 text-slate-700">
          <input type="checkbox" checked={value === f} onChange={() => onChange(value === f ? '' : f)} className="h-4 w-4 accent-blue-600" />
          {f === 'EV' ? 'EV (Electric)' : 'Petrol'}
        </label>
      ))}
    </div>
  );
}

export function BikeModelsView({ models }: { models: Model[] }) {
  const [newName, setNewName] = useState('');
  const [newFuel, setNewFuel] = useState<FuelType | ''>('');
  const [editId, setEditId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editFuel, setEditFuel] = useState<FuelType | ''>('');
  const { pending, run } = useAction();
  const can = useCan();

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newFuel) return;
    run(
      () => addBikeModel(newName, newFuel),
      () => {
        setNewName('');
        setNewFuel('');
      },
    );
  };

  const saveEdit = () => {
    if (editId === null || !editName.trim()) return;
    run(
      () => updateBikeModel(editId, editName, editFuel || null),
      () => setEditId(null),
    );
  };

  const notSet = models.filter((m) => !m.fuelType).length;

  return (
    <>
      {can('settings', 'add') && (
        <form onSubmit={add} className={`${cardCls} flex flex-col gap-3 p-4 lg:flex-row lg:items-center`}>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New model, e.g. Bajaj Pulsar N160"
            maxLength={100}
            className={`${inputCls} lg:max-w-sm`}
          />
          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-slate-500">Bike type *</span>
            <FuelPick value={newFuel} onChange={setNewFuel} />
          </div>
          <button type="submit" disabled={pending || !newName.trim() || !newFuel} className={`${btn('primary')} shrink-0 lg:ml-auto`}>
            <Plus className="h-4 w-4" /> Add Model
          </button>
        </form>
      )}

      {notSet > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">
          {notSet} model{notSet === 1 ? ' has' : 's have'} no bike type yet — click ✎ to set Petrol or EV.
        </p>
      )}

      <div className={`${cardCls} overflow-hidden`}>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className={theadRowCls}>
              <th className="px-4 py-3">Bike Model ({models.length})</th>
              <th className="px-4 py-3">Bike Type</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {models.length === 0 && <EmptyRow colSpan={3}>No bike models yet — add one above.</EmptyRow>}
            {models.map((m) =>
              editId === m.id ? (
                <tr key={m.id} className="bg-blue-50/40">
                  <td className="px-4 py-2">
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
                  </td>
                  <td className="px-4 py-2">
                    <FuelPick value={editFuel} onChange={setEditFuel} />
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
                <tr key={m.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5">
                    <span className="font-medium text-slate-800">{m.name}</span>
                    {m.bikes > 0 && (
                      <span className="ml-2 text-xs text-slate-400">
                        {m.bikes} bike{m.bikes === 1 ? '' : 's'}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">{m.fuelType ? <FuelBadge type={m.fuelType} /> : <span className="text-xs text-amber-600">Not set</span>}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex justify-end gap-1">
                      {can('settings', 'edit') && (
                        <button
                          type="button"
                          title="Edit"
                          onClick={() => {
                            setEditId(m.id);
                            setEditName(m.name);
                            setEditFuel(m.fuelType ?? '');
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
                          onClick={() => confirm(`Delete "${m.name}"? Registered bikes keep their model.`) && run(() => deleteBikeModel(m.id))}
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
