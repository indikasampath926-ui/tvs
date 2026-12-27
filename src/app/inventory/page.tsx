import { getParts } from '@/lib/data';
import { getWarrantyInStockCount } from '@/lib/warranty-data';
import { InventoryView } from './InventoryView';
import { StockPoolTabs } from './StockPoolTabs';
import { requirePage } from '@/lib/session';
import { hasPerm } from '@/lib/permissions';

export default async function InventoryPage() {
  const user = await requirePage('inventory');
  const [parts, warrantyInStock] = await Promise.all([getParts(), getWarrantyInStockCount()]);
  return (
    <>
      <StockPoolTabs active="retail" warrantyInStock={warrantyInStock} />
      <InventoryView parts={parts} isAdmin={user.role === 'Admin'} canImport={hasPerm(user.permissions, 'inventory', 'add')} />
    </>
  );
}
