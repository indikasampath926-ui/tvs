import { getAllowanceTypes } from '@/lib/data';
import { requirePage } from '@/lib/session';
import { PayrollSettingsView } from './PayrollSettingsView';

export default async function PayrollSettingsPage() {
  await requirePage('payroll');
  return <PayrollSettingsView allowances={await getAllowanceTypes()} />;
}
