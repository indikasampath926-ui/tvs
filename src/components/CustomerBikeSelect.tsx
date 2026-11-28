'use client';

import { inputCls, labelCls } from './ui';
import type { Bike, Customer } from '@/lib/types';

/** Customer dropdown + motorcycle dropdown filtered to that customer. */
export function CustomerBikeSelect({
  customers,
  bikes,
  customerId,
  bikeId,
  onChange,
  disabled,
}: {
  customers: Customer[];
  bikes: Bike[];
  customerId: number;
  bikeId: number;
  onChange: (customerId: number, bikeId: number) => void;
  disabled?: boolean;
}) {
  const custBikes = bikes.filter((b) => b.customerId === customerId);
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div>
        <label className={labelCls}>Customer *</label>
        <select
          required
          disabled={disabled}
          value={customerId || ''}
          onChange={(e) => {
            const cid = Number(e.target.value);
            onChange(cid, bikes.find((b) => b.customerId === cid)?.id ?? 0);
          }}
          className={inputCls}
        >
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.phone})
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls}>Motorcycle *</label>
        <select required disabled={disabled} value={bikeId || ''} onChange={(e) => onChange(customerId, Number(e.target.value))} className={inputCls}>
          {custBikes.length === 0 && <option value="">No bikes registered for this customer</option>}
          {custBikes.map((b) => (
            <option key={b.id} value={b.id}>
              {b.plateNumber} — {b.makeModel}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function defaultSelection(bikes: Bike[], customers: Customer[], customerId?: number, bikeId?: number) {
  const cid = customerId || customers[0]?.id || 0;
  const bid = bikeId || bikes.find((b) => b.customerId === cid)?.id || 0;
  return { customerId: cid, bikeId: bid };
}
