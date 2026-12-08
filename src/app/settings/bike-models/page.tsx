import { getBikeModels } from '@/lib/data';
import { BikeModelsView } from './BikeModelsView';
import { requirePage } from '@/lib/session';

export default async function BikeModelsPage() {
  await requirePage('settings');
  return <BikeModelsView models={await getBikeModels()} />;
}
