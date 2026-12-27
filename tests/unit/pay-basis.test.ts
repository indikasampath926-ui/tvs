import { describe, expect, it } from 'vitest';
import { basicPay, calcNetSalary } from '@/lib/payroll';

describe('pay basis', () => {
  it('pays a monthly salary in full, whatever the days', () => {
    expect(basicPay('Monthly', 50000, 20)).toBe(50000);
    expect(basicPay('Monthly', 50000, 0)).toBe(50000);
  });

  it('pays a daily salary for each day worked, half days included', () => {
    expect(basicPay('Daily', 2000, 22)).toBe(44000);
    expect(basicPay('Daily', 2000, 22.5)).toBe(45000);
    expect(basicPay('Daily', 1833.33, 3)).toBe(5499.99);
    expect(basicPay('Daily', 2000, 0)).toBe(0);
    expect(basicPay('Daily', 2000, -1)).toBe(0);
  });

  it('feeds the net pay like a monthly basic', () => {
    const { gross, net } = calcNetSalary({ baseSalary: basicPay('Daily', 2500, 20), overtimeHours: 2, overtimeRate: 300, commissionBonus: 0, advances: 5000 });
    expect(gross).toBe(50600);
    expect(net).toBe(45600);
  });
});
