import { getCashCategories } from '@/lib/data';
import { CashCategoriesView } from './CashCategoriesView';

export default async function CashCategoriesPage() {
  return <CashCategoriesView categories={await getCashCategories()} />;
}
