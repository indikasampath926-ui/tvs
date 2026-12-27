import { getParts, getSuppliers } from '@/lib/data';
import { getWarrantyBikeOptions, getWarrantyJobOptions, getWarrantyStock } from '@/lib/warranty-data';
import { requirePage } from '@/lib/session';
import { StockPoolTabs } from '../StockPoolTabs';
import { WarrantyStockView } from './WarrantyStockView';

export default async function WarrantyStockPage() {
  await requirePage('inventory');
  const [items, bikes, jobs, parts, suppliers] = await Promise.all([
    getWarrantyStock(),
    getWarrantyBikeOptions(),
    getWarrantyJobOptions(),
    getParts(),
    getSuppliers(),
  ]);
  return (
    <>
      <StockPoolTabs active="warranty" warrantyInStock={items.filter((i) => i.status === 'In Stock').length} />
      <WarrantyStockView items={items} bikes={bikes} jobs={jobs} parts={parts} suppliers={suppliers} />
    </>
  );
}
