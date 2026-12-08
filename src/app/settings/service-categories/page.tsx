import { getServiceCategories } from '@/lib/data';
import { ServiceCategoriesView } from './ServiceCategoriesView';
import { requirePage } from '@/lib/session';

export default async function ServiceCategoriesPage() {
  await requirePage('settings');
  return <ServiceCategoriesView categories={await getServiceCategories()} />;
}
