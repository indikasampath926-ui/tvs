'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { addBikeModel, listBikeModels } from '@/actions/bike-models';
import type { FuelType } from '@/lib/types';
import { SearchSelect } from './SearchSelect';
import { btn, inputCls } from './ui';

type Model = { name: string; fuelType: FuelType | null };

/** ⚡ EV / ⛽ Petrol label. */
export function FuelBadge({ type }: { type: FuelType | null | undefined }) {
  if (!type) return null;
  return (
    <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${type === 'EV' ? 'bg-emerald-100 text-emerald-700' : 'bg-orange-100 text-orange-700'}`}>
      {type === 'EV' ? '⚡ EV' : '⛽ Petrol'}
    </span>
  );
}

/**
 * Model: pick from the list in Settings → Bike Models (type to search); the selected model's bike type (Petrol / EV) is shown.
 * With `allowAdd`, a "New" button adds a model — with its bike type — to that list and selects it.
 * Works inside a plain <form> through `name` (hidden input), or controlled with `value` / `onChange`.
 */
export function BikeModelSelect({
  name,
  value,
  defaultValue = '',
  onChange,
  allowAdd = false,
  placeholder = 'Select bike model',
}: {
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (model: string) => void;
  allowAdd?: boolean;
  placeholder?: string;
}) {
  const [models, setModels] = useState<Model[]>([]);
  const [own, setOwn] = useState(defaultValue);
  const current = value ?? own;
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [draftFuel, setDraftFuel] = useState<FuelType | ''>('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    listBikeModels()
      .then((list) => alive && setModels(list))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const select = (model: string) => {
    if (value === undefined) setOwn(model);
    onChange?.(model);
  };

  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  // A model saved earlier but no longer in the list still shows as selected.
  const list = useMemo<Model[]>(() => (current && !models.some((m) => same(m.name, current)) ? [{ name: current, fuelType: null }, ...models] : models), [models, current]);
  const options = useMemo(() => list.map((m, i) => ({ value: i + 1, label: m.name, hint: m.fuelType ? (m.fuelType === 'EV' ? '⚡ EV' : '⛽ Petrol') : undefined })), [list]);
  const selectedId = list.findIndex((m) => same(m.name, current)) + 1;
  const selected = list[selectedId - 1];

  const closeAdd = () => {
    setAdding(false);
    setDraft('');
    setDraftFuel('');
    setError('');
  };

  const save = async () => {
    const model = draft.trim().replace(/\s+/g, ' ');
    if (!model) return;
    const existing = models.find((m) => same(m.name, model));
    if (existing) {
      select(existing.name);
      closeAdd();
      return;
    }
    if (!draftFuel) {
      setError('Select the bike type: Petrol or EV.');
      return;
    }
    setSaving(true);
    setError('');
    const res = await addBikeModel(model, draftFuel);
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setModels((l) => [...l, { name: model, fuelType: draftFuel }].sort((a, b) => a.name.localeCompare(b.name)));
    select(model);
    closeAdd();
  };

  return (
    <div>
      {name && <input type="hidden" name={name} value={current} />}
      {adding ? (
        <div className="space-y-2">
          <div className="flex gap-1.5">
            <input
              autoFocus
              value={draft}
              maxLength={100}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  save();
                }
                if (e.key === 'Escape') closeAdd();
              }}
              placeholder="New model, e.g. Bajaj Pulsar N160"
              className={inputCls}
            />
            <button type="button" title="Save model" disabled={saving || !draft.trim() || !draftFuel} onClick={save} className={btn('primary')}>
              <Check className="h-4 w-4" />
            </button>
            <button type="button" title="Cancel" onClick={closeAdd} className={btn('secondary')}>
              <X className="h-4 w-4" />
            </button>
          </div>
          {/* Bike type of the new model — one of the two. */}
          <div className="flex items-center gap-4 text-sm">
            <span className="text-xs font-medium text-slate-500">Bike type *</span>
            {(['Petrol', 'EV'] as const).map((f) => (
              <label key={f} className="flex cursor-pointer items-center gap-1.5 text-slate-700">
                <input type="checkbox" checked={draftFuel === f} onChange={() => setDraftFuel(draftFuel === f ? '' : f)} className="h-4 w-4 accent-blue-600" />
                {f === 'EV' ? 'EV (Electric)' : 'Petrol'}
              </label>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="flex gap-1.5">
            <div className="min-w-0 flex-1">
              <SearchSelect
                options={options}
                value={selectedId}
                onChange={(i) => select(list[i - 1]?.name ?? '')}
                placeholder={placeholder}
                emptyText={allowAdd ? 'Not in the list — use New' : 'Not in the list — add it in Settings → Bike Models'}
                clearable
              />
            </div>
            {allowAdd && (
              <button type="button" title="Add a new model" onClick={() => setAdding(true)} className={`${btn('secondary')} shrink-0`}>
                <Plus className="h-4 w-4" /> New
              </button>
            )}
          </div>
          {selected && (
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500">
              Bike type:{' '}
              {selected.fuelType ? (
                <FuelBadge type={selected.fuelType} />
              ) : (
                <span className="text-amber-600">not set — set it in Settings → Bike Models</span>
              )}
            </p>
          )}
        </>
      )}
      {error && <p className="mt-1 text-[11px] text-rose-600">{error}</p>}
    </div>
  );
}
