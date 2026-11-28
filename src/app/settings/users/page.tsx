import { getSystemUsers } from '@/lib/data';
import { UsersView } from './UsersView';

export default async function SystemUsersPage() {
  return <UsersView users={await getSystemUsers()} />;
}
