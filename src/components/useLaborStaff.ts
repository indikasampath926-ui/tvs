'use client';

import { useEffect, useState } from 'react';
import { listLaborStaff } from '@/actions/staff-list';

/** laborPct: fixed share (%) of the labour charge set in Staff & Payroll; null = typed on the invoice. */
export type LaborStaff = { id: number; employeeNo: string | null; name: string; role: string; laborPct: number | null };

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
