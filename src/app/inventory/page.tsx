import { getParts } from '@/lib/data';
import { InventoryView } from './InventoryView';
import { requirePage } from '@/lib/session';

/** Pages allowed as the "back" target after the Add New Part shortcut (never a free URL). */
const BACK_PAGES = ['/parts-sales'];

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ new?: string; back?: string }> }) {
  await requirePage('inventory');
  const { new: openNew, back } = await searchParams;
  return <InventoryView parts={await getParts()} openNew={openNew === '1'} backTo={back && BACK_PAGES.includes(back) ? back : undefined} />;
}
