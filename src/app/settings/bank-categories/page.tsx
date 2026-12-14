import { getBankCategories } from '@/lib/data';
import { requirePage } from '@/lib/session';
import { BankCategoriesView } from './BankCategoriesView';

export default async function BankCategoriesPage() {
  await requirePage('settings');
  return <BankCategoriesView categories={await getBankCategories()} />;
}
