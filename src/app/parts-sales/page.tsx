import { getCustomers, getInvoices, getParts, getStaff, getSystemUsers } from '@/lib/data';
import { PartsSalesView } from './PartsSalesView';
import { requirePage } from '@/lib/session';

export default async function PartsSalesPage() {
  await requirePage('parts_sales');
  const [sales, customers, parts, users, staff] = await Promise.all([
    getInvoices({ partsSales: true }),
    getCustomers(),
    getParts(),
    getSystemUsers(),
    getStaff(),
  ]);
  // Cashier dropdown: Staff & Payroll members whose role says Cashier (so payroll can count their sales by name),
  // plus active System Users with the Cashier role. A system user whose name starts with a staff cashier's name is left out.
  const staffCashiers = staff.filter((s) => /cashier/i.test(s.role)).map((s) => s.name);
  const userCashiers = users
    .filter((u) => u.isActive && u.role === 'Cashier')
    .map((u) => u.name)
    .filter((n) => !staffCashiers.some((sc) => n === sc || n.startsWith(sc + ' ')));
  const cashiers = [...staffCashiers, ...userCashiers];
  return <PartsSalesView sales={sales} customers={customers} parts={parts} cashiers={cashiers} />;
}
