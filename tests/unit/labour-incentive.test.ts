import { describe, expect, it } from 'vitest';
import { calcLabourIncentive, isWorkshopRole } from '@/lib/payroll';

describe('labour charges incentive', () => {
  it('gives a % of the labour charges or a fixed amount', () => {
    expect(calcLabourIncentive({ charges: 5900, mode: 'pct', value: 10 })).toBe(590);
    expect(calcLabourIncentive({ charges: 1234.5, mode: 'pct', value: 7.5 })).toBe(92.59);
    expect(calcLabourIncentive({ charges: 5900, mode: 'amount', value: 1500 })).toBe(1500);
    expect(calcLabourIncentive({ charges: 5900, mode: null, value: 10 })).toBe(0);
  });

  it('lists workshop designations as mechanics', () => {
    for (const r of ['Mechanic', 'Senior Mechanic', 'Junior Technician / Service Wash', 'Engine & Electrical Specialist']) expect(isWorkshopRole(r)).toBe(true);
    for (const r of ['Cashier', 'Service Advisor', 'Workshop Manager']) expect(isWorkshopRole(r)).toBe(false);
  });
});
