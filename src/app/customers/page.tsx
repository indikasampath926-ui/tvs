import { getBikes, getCustomers, getJobCountsByCustomer, getServiceCategories } from '@/lib/data';
import { CustomersView } from './CustomersView';

export default async function CustomersPage() {
  const [customers, bikes, jobCounts, serviceCategories] = await Promise.all([getCustomers(), getBikes(), getJobCountsByCustomer(), getServiceCategories()]);
  return <CustomersView customers={customers} bikes={bikes} jobCounts={jobCounts} serviceCategories={serviceCategories} />;
}
