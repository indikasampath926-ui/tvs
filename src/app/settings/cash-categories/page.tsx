import { getCashCategories } from '@/lib/data';
import { CashCategoriesView } from './CashCategoriesView';
import { requirePage } from '@/lib/session';

export default async function CashCategoriesPage() {
  await requirePage('settings');
  return <CashCategoriesView categories={await getCashCategories()} />;
}
