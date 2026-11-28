import { getParts } from '@/lib/data';
import { InventoryView } from './InventoryView';

export default async function InventoryPage() {
  return <InventoryView parts={await getParts()} />;
}
