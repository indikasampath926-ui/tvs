import { getServiceCategories } from '@/lib/data';
import { ServiceCategoriesView } from './ServiceCategoriesView';

export default async function ServiceCategoriesPage() {
  return <ServiceCategoriesView categories={await getServiceCategories()} />;
}
