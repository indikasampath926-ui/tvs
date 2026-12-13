import { beforeEach, describe, expect, it } from 'vitest';
import { addStaff, setStaffEmployeeNo } from '@/actions/payroll';
import { getPayroll } from '@/lib/data';
import { fails, ok, one, resetDb, signInAs } from './helpers';

beforeEach(async () => {
  const u = await resetDb();
  signInAs(u.admin);
});

const empNo = (name: string) => one<{ no: string | null }>('SELECT employee_no AS no FROM staff WHERE full_name = ?', [name]);

describe('staff employee number', () => {
  it('saves the Employee No. (upper-case), keeps it unique and lets it be changed or cleared', async () => {
    ok(await addStaff({ employeeNo: ' emp-001 ', name: 'Saman Kumara', role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 }));
    expect((await empNo('Saman Kumara')).no).toBe('EMP-001');

    fails(
      await addStaff({ employeeNo: 'EMP-001', name: 'Ruwan Pradeep', role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 }),
      /already used by Saman Kumara/,
    );
    ok(await addStaff({ name: 'Ruwan Pradeep', role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 }));
    expect((await empNo('Ruwan Pradeep')).no).toBeNull();

    const { id } = await one<{ id: number }>("SELECT id FROM staff WHERE full_name = 'Ruwan Pradeep'");
    fails(await setStaffEmployeeNo(id, 'emp-001'), /already used/);
    ok(await setStaffEmployeeNo(id, 'EMP-002'));
    const rows = await getPayroll('2026-12');
    expect(rows.map((r) => r.employeeNo)).toEqual(['EMP-001', 'EMP-002']);

    ok(await setStaffEmployeeNo(id, ''));
    expect((await empNo('Ruwan Pradeep')).no).toBeNull();
  });
});
