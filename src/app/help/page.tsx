import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/session';
import { UserManual } from './UserManual';

export const metadata = { title: 'Help — User Manual' };

/** User manual: open to every signed-in user, whatever their privileges. */
export default async function HelpPage() {
  if (!(await getSessionUser())) redirect('/login?next=/help');
  return <UserManual />;
}
