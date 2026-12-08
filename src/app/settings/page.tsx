import { redirect } from 'next/navigation';
import { hasPerm } from '@/lib/permissions';
import { getSessionUser } from '@/lib/session';

/** Opens the first Settings tab this user may see. */
export default async function SettingsPage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  if (hasPerm(user.permissions, 'users')) redirect('/settings/users');
  if (hasPerm(user.permissions, 'settings')) redirect('/settings/service-categories');
  redirect('/no-access');
}
