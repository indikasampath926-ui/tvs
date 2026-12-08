import { getSystemUsers } from '@/lib/data';
import { UsersView } from './UsersView';
import { requirePage } from '@/lib/session';

export default async function SystemUsersPage() {
  await requirePage('users');
  return <UsersView users={await getSystemUsers()} />;
}
