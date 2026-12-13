'use server';

import { getSessionUser } from '@/lib/session';
import { getStaff } from '@/lib/data';

/** Active staff from Staff & Payroll — the names offered in the labour pickers (invoices, quotations, job cards). */
export async function listLaborStaff(): Promise<{ id: number; employeeNo: string | null; name: string; role: string; laborPct: number | null }[]> {
  if (!(await getSessionUser())) return [];
  const staff = await getStaff();
  return staff.map(({ id, employeeNo, name, role, laborPct }) => ({ id, employeeNo, name, role, laborPct: laborPct === null ? null : Number(laborPct) }));
}
