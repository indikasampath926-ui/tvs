import { getParts } from '@/lib/data';
import { getWarrantyInStockCount } from '@/lib/warranty-data';
import { requirePage } from '@/lib/session';
import { StockPoolTabs } from '../StockPoolTabs';
import { BarcodeLabelsView } from './BarcodeLabelsView';

export default async function BarcodeLabelsPage() {
  await requirePage('inventory');
  const [parts, warrantyInStock] = await Promise.all([getParts(), getWarrantyInStockCount()]);
  return (
    <>
      <StockPoolTabs active="labels" warrantyInStock={warrantyInStock} />
      <BarcodeLabelsView parts={parts} />
    </>
  );
}
