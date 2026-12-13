import { beforeEach, describe, expect, it } from 'vitest';
import { addStaff, markStaffResigned, setStaffEmployeeNo } from '@/actions/payroll';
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
      /already given to Saman Kumara/,
    );
    ok(await addStaff({ name: 'Ruwan Pradeep', role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 }));
    expect((await empNo('Ruwan Pradeep')).no).toBeNull();

    const { id } = await one<{ id: number }>("SELECT id FROM staff WHERE full_name = 'Ruwan Pradeep'");
    fails(await setStaffEmployeeNo(id, 'emp-001'), /already given/);
    ok(await setStaffEmployeeNo(id, 'EMP-002'));
    const rows = await getPayroll('2026-12');
    expect(rows.map((r) => r.employeeNo)).toEqual(['EMP-001', 'EMP-002']);

    ok(await setStaffEmployeeNo(id, ''));
    expect((await empNo('Ruwan Pradeep')).no).toBeNull();
  });

  it('never gives out a number again: not after it is changed, and not after the employee resigns', async () => {
    const add = (employeeNo: string, name: string) => addStaff({ employeeNo, name, role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 });
    ok(await add('EMP-001', 'Saman Kumara'));
    ok(await add('EMP-002', 'Ruwan Pradeep'));
    const saman = await one<{ id: number }>("SELECT id FROM staff WHERE full_name = 'Saman Kumara'");

    // Changed number: the old one stays reserved for Saman (he may switch back), nobody else gets it.
    ok(await setStaffEmployeeNo(saman.id, 'EMP-010'));
    fails(await add('EMP-001', 'Kavindu Lakshan'), /already given to Saman Kumara.*never reused/);
    ok(await setStaffEmployeeNo(saman.id, 'EMP-001'));

    // Resigned and joined again: must be registered with a new number.
    ok(await markStaffResigned(saman.id));
    expect((await getPayroll('2026-12')).map((r) => r.name)).toEqual(['Ruwan Pradeep']);
    fails(await add('EMP-001', 'Saman Kumara'), /already given to Saman Kumara \(resigned\)/);
    fails(await add('EMP-010', 'Saman Kumara'), /resigned/);
    ok(await add('EMP-003', 'Saman Kumara'));
    expect((await getPayroll('2026-12')).map((r) => r.employeeNo)).toEqual(['EMP-002', 'EMP-003']);
  });
});
