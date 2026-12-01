'use client';

import { useEffect, useState } from 'react';
import { listLaborStaff } from '@/actions/staff-list';

export type LaborStaff = { id: number; name: string; role: string };

/** Mechanics from Staff & Payroll, loaded when a labour picker mounts. */
export function useLaborStaff(): LaborStaff[] {
  const [staff, setStaff] = useState<LaborStaff[]>([]);
  useEffect(() => {
    let alive = true;
    listLaborStaff()
      .then((list) => alive && setStaff(list))
      .catch(() => {}); // no list → the field still works as free text
    return () => {
      alive = false;
    };
  }, []);
  return staff;
}
