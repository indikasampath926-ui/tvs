import { getBusinessProfile } from '@/lib/business-profile';
import { requirePage } from '@/lib/session';
import { BusinessProfileView } from './BusinessProfileView';

export default async function BusinessProfilePage() {
  const user = await requirePage('settings');
  return <BusinessProfileView profile={await getBusinessProfile()} canEdit={user.role === 'Admin'} />;
}
