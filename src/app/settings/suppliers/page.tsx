import { getSuppliers } from '@/lib/data';
import { SuppliersView } from './SuppliersView';
import { requirePage } from '@/lib/session';

export default async function SuppliersPage() {
  await requirePage('settings');
  return <SuppliersView suppliers={await getSuppliers()} />;
}
