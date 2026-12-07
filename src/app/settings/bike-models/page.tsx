import { getBikeModels } from '@/lib/data';
import { BikeModelsView } from './BikeModelsView';

export default async function BikeModelsPage() {
  return <BikeModelsView models={await getBikeModels()} />;
}
