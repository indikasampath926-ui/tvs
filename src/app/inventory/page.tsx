import { getParts } from '@/lib/data';
import { InventoryView } from './InventoryView';
import { requirePage } from '@/lib/session';
import { hasPerm } from '@/lib/permissions';

export default async function InventoryPage() {
  const user = await requirePage('inventory');
  return <InventoryView parts={await getParts()} isAdmin={user.role === 'Admin'} canImport={hasPerm(user.permissions, 'inventory', 'add')} />;
}
