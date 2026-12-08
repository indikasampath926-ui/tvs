import { getParts } from '@/lib/data';
import { InventoryView } from './InventoryView';
import { requirePage } from '@/lib/session';

export default async function InventoryPage() {
  await requirePage('inventory');
  return <InventoryView parts={await getParts()} />;
}
