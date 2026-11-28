export interface SalaryInput {
  baseSalary: number;
  overtimeHours: number;
  overtimeRate: number;
  commissionBonus: number;
  advances: number;
}

export function calcNetSalary(s: SalaryInput) {
  const otPay = (Number(s.overtimeHours) || 0) * (Number(s.overtimeRate) || 0);
  const gross = (Number(s.baseSalary) || 0) + otPay + (Number(s.commissionBonus) || 0);
  const net = Math.max(0, gross - (Number(s.advances) || 0));
  return { otPay, gross, net };
}
