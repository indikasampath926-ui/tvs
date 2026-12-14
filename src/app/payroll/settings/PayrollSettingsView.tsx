'use client';

import { useState } from 'react';
import { Check, Pause, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import { addAllowanceType, deleteAllowanceType, setAllowanceActive, updateAllowanceType } from '@/actions/allowances';
import { useCan } from '@/components/Permissions';
import { Badge, EmptyRow, btn, cardCls, inputCls, theadRowCls, useAction } from '@/components/ui';
import { formatLKR } from '@/lib/format';
import type { AllowanceCalc, AllowanceType } from '@/lib/types';

type Draft = { name: string; calc: AllowanceCalc; defaultRate: string };
const empty: Draft = { name: '', calc: 'amount', defaultRate: '' };
const rateText = (a: { calc: AllowanceCalc; defaultRate: number }) =>
  a.calc === 'pct' ? `${a.defaultRate}% of basic salary` : `${formatLKR(a.defaultRate)} / month`;

/** Type (Rs. / %) and default rate — shared by the add row and the edit row. */
function DraftFields({ d, set }: { d: Draft; set: (d: Draft) => void }) {
  return (
    <>
      <select value={d.calc} onChange={(e) => set({ ...d, calc: e.target.value as AllowanceCalc })} className={`${inputCls} py-1.5 sm:w-52`}>
        <option value="amount">Fixed amount (Rs. / month)</option>
        <option value="pct">% of basic salary</option>
      </select>
      <div className="relative sm:w-40">
        <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-slate-400">{d.calc === 'pct' ? '%' : 'Rs.'}</span>
        <input
          type="number"
          min={0}
          max={d.calc === 'pct' ? 100 : undefined}
          step="0.01"
          value={d.defaultRate}
          onChange={(e) => set({ ...d, defaultRate: e.target.value })}
          placeholder="Default rate"
          className={`${inputCls} py-1.5 pl-9 text-right`}
        />
      </div>
    </>
  );
}

/** Staff & Payroll → Payroll Settings: allowance types added to every active staff member's pay. */
export function PayrollSettingsView({ allowances }: { allowances: AllowanceType[] }) {
  const can = useCan();
  const canEdit = can('payroll', 'edit');
  const [draft, setDraft] = useState<Draft>(empty);
  const [editId, setEditId] = useState<number | null>(null);
  const [edit, setEdit] = useState<Draft>(empty);
  const { pending, run } = useAction();

  const saveEdit = () =>
    editId !== null &&
    edit.name.trim() &&
    run(
      () => updateAllowanceType(editId, edit),
      () => setEditId(null),
    );

  return (
    <>
      <div className={`${cardCls} space-y-1 p-4`}>
        <h2 className="text-sm font-semibold text-slate-900">Allowances</h2>
        <p className="text-xs text-slate-500">
          Each allowance is added to every active staff member&apos;s pay at its default rate — a fixed amount, or a % of their basic salary. It can be changed
          for one person on their payslip (Adjust / Payslip). Changing a default affects unpaid payslips only; paid payslips keep what was paid.
        </p>
      </div>

      {canEdit && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.name.trim())
              run(
                () => addAllowanceType(draft),
                () => setDraft(empty),
              );
          }}
          className={`${cardCls} flex flex-col gap-3 p-4 lg:flex-row lg:items-center`}
        >
          <input
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            maxLength={60}
            placeholder="New allowance, e.g. Transport, Meal, Attendance"
            className={`${inputCls} lg:max-w-xs`}
          />
          <DraftFields d={draft} set={setDraft} />
          <button type="submit" disabled={pending || !draft.name.trim()} className={`${btn('primary')} shrink-0 lg:ml-auto`}>
            <Plus className="h-4 w-4" /> Add Allowance
          </button>
        </form>
      )}

      <div className={`${cardCls} overflow-hidden`}>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className={theadRowCls}>
              <th className="px-4 py-3">Allowance ({allowances.length})</th>
              <th className="px-4 py-3">Default Rate</th>
              <th className="px-4 py-3">Status</th>
              {canEdit && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {allowances.length === 0 && <EmptyRow colSpan={canEdit ? 4 : 3}>No allowances yet{canEdit ? ' — add one above.' : '.'}</EmptyRow>}
            {allowances.map((a) =>
              editId === a.id ? (
                <tr key={a.id} className="bg-blue-50/40">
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
                  <td colSpan={2} className="px-4 py-2">
                    <div className="flex flex-wrap items-center gap-2">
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
                <tr key={a.id} className={`hover:bg-slate-50/70 ${a.isActive ? '' : 'text-slate-400'}`}>
                  <td className={`px-4 py-2.5 font-medium ${a.isActive ? 'text-slate-800' : ''}`}>{a.name}</td>
                  <td className="px-4 py-2.5 text-xs">{rateText(a)}</td>
                  <td className="px-4 py-2.5">
                    <Badge cls={a.isActive ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-500'}>
                      {a.isActive ? 'In use' : 'Stopped'}
                    </Badge>
                  </td>
                  {canEdit && (
                    <td className="px-4 py-2.5">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          title="Edit"
                          onClick={() => {
                            setEditId(a.id);
                            setEdit({ name: a.name, calc: a.calc, defaultRate: String(a.defaultRate) });
                          }}
                          className={btn('secondary', 'sm')}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title={a.isActive ? 'Stop — no longer added to unpaid payslips' : 'Resume'}
                          disabled={pending}
                          onClick={() => run(() => setAllowanceActive(a.id, !a.isActive))}
                          className={btn('secondary', 'sm')}
                        >
                          {a.isActive ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          title="Delete (only if no paid payslip has it — otherwise stop it)"
                          disabled={pending}
                          onClick={() => confirm(`Delete allowance "${a.name}"?`) && run(() => deleteAllowanceType(a.id))}
                          className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 disabled:opacity-30"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
