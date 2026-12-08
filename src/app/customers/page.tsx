import { getBikes, getCustomers, getJobCountsByCustomer, getServiceCategories } from '@/lib/data';
import { CustomersView } from './CustomersView';
import { requirePage } from '@/lib/session';

export default async function CustomersPage() {
  await requirePage('customers');
  const [customers, bikes, jobCounts, serviceCategories] = await Promise.all([getCustomers(), getBikes(), getJobCountsByCustomer(), getServiceCategories()]);
  return <CustomersView customers={customers} bikes={bikes} jobCounts={jobCounts} serviceCategories={serviceCategories} />;
}
