'use client';

import { useState } from 'react';
import { PlateInput } from './PlateInput';
import { inputCls, labelCls } from './ui';
import { UNREG_MAX, isUnregistered, tidyUnreg } from '@/lib/plate';

/**
 * Registration plate + a separate "Unregistered No." for bikes that have no number plate yet.
 * One of the two is needed. When the plate arrives, type it in; the unregistered number stays on the bike (still searchable).
 * Form fields: plateNumber, tempNumber.
 */
export function PlateFields({ plate = '', tempNumber = '' }: { plate?: string; tempNumber?: string | null }) {
  const [temp, setTemp] = useState(tempNumber ?? '');
  // A bike saved without a plate is stored as "UNREG <no>": show empty plate boxes for it.
  const realPlate = isUnregistered(plate) ? '' : plate;
  return (
    <>
      <div>
        <label className={labelCls}>Registration Plate No {temp.trim() ? <span className="font-normal text-slate-400">(when received)</span> : '*'}</label>
        <PlateInput required={!temp.trim()} name="plateNumber" defaultValue={realPlate} />
      </div>
      <div>
        <label className={labelCls}>
          Unregistered No. <span className="font-normal text-slate-400">(bike without a plate yet)</span>
        </label>
        <input
          name="tempNumber"
          value={temp}
          onChange={(e) => setTemp(tidyUnreg(e.target.value))}
          maxLength={UNREG_MAX}
          autoComplete="off"
          placeholder="e.g. chassis no. or temporary no."
          className={`${inputCls} font-semibold tracking-wider uppercase`}
        />
      </div>
    </>
  );
}
