'use client';

import { useMemo } from 'react';
import { Plus } from 'lucide-react';
import { labelCls } from './ui';
import { SearchSelect } from './SearchSelect';
import type { Bike, Customer } from '@/lib/types';

/**
 * Searchable registration-plate picker (all bikes; picking one fills in the owner)
 * + searchable customer picker (by name or phone; picking one selects their first bike).
 */
export function CustomerBikeSelect({
  customers,
  bikes,
  customerId,
  bikeId,
  onChange,
  disabled,
  onNewBike,
  plateOptional,
}: {
  customers: Customer[];
  bikes: Bike[];
  customerId: number;
  bikeId: number;
  onChange: (customerId: number, bikeId: number) => void;
  disabled?: boolean;
  /** When given, shows a "+ New Bike" button next to the plate field. */
  onNewBike?: () => void;
  /** Quotations: the bike may be left empty (customer is then required), and picking a customer doesn't auto-pick a bike. */
  plateOptional?: boolean;
}) {
  const bikeOptions = useMemo(
    () =>
      [...bikes]
        .sort((a, b) => a.plateNumber.localeCompare(b.plateNumber))
        // The Unregistered No. is in the hint, so a bike can still be found by it after its plate arrives.
        .map((b) => ({
          value: b.id,
          label: b.plateNumber,
          hint: b.tempNumber && !b.plateNumber.endsWith(b.tempNumber) ? `${b.makeModel} • ${b.tempNumber}` : b.makeModel,
        })),
    [bikes],
  );
  const customerOptions = useMemo(() => customers.map((c) => ({ value: c.id, label: c.name, hint: c.phone })), [customers]);
  const custHasBikes = bikes.some((b) => b.customerId === customerId);

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div>
        <label className={labelCls}>Registration Plate No{plateOptional ? '' : ' *'}</label>
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <SearchSelect
              options={bikeOptions}
              value={bikeId}
              disabled={disabled}
              placeholder={customerId && !custHasBikes ? 'No bikes registered for this customer' : 'Select bike number'}
              emptyText="No bike with that number"
              clearable={plateOptional}
              onChange={(bid) => onChange(bikes.find((b) => b.id === bid)?.customerId ?? customerId, bid)}
            />
          </div>
          {onNewBike && (
            <button
              type="button"
              onClick={onNewBike}
              disabled={disabled}
              title="Add a new bike"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 text-sm font-medium whitespace-nowrap text-blue-600 transition-colors hover:bg-blue-100 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              New Bike
            </button>
          )}
        </div>
      </div>
      <div>
        <label className={labelCls}>Customer{plateOptional ? ' *' : ''}</label>
        <SearchSelect
          options={customerOptions}
          value={customerId}
          disabled={disabled}
          placeholder="Select customer name"
          emptyText="No customer with that name or phone"
          onChange={(cid) => onChange(cid, plateOptional ? 0 : (bikes.find((b) => b.customerId === cid)?.id ?? 0))}
        />
      </div>
    </div>
  );
}

export function defaultSelection(bikes: Bike[], customers: Customer[], customerId?: number, bikeId?: number) {
  // Nothing is preselected unless a customer/bike was passed in, so the placeholders show.
  const cid = customerId || 0;
  const bid = bikeId || (cid ? bikes.find((b) => b.customerId === cid)?.id : 0) || 0;
  return { customerId: cid, bikeId: bid };
}
