import { getSuppliers } from '@/lib/data';
import { SuppliersView } from './SuppliersView';

export default async function SuppliersPage() {
  return <SuppliersView suppliers={await getSuppliers()} />;
}
