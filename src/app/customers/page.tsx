import { getBikes, getCustomers, getJobCountsByCustomer } from '@/lib/data';
import { CustomersView } from './CustomersView';

export default async function CustomersPage() {
  const [customers, bikes, jobCounts] = await Promise.all([getCustomers(), getBikes(), getJobCountsByCustomer()]);
  return <CustomersView customers={customers} bikes={bikes} jobCounts={jobCounts} />;
}
