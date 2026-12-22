import { redirect } from 'next/navigation';
import { getApprovalSettings, getChangeRequests } from '@/lib/data';
import { getSessionUser } from '@/lib/session';
import { ApprovalsView } from './ApprovalsView';

/** Approvals: Admins review Staff edits held for approval; everyone else sees their own requests. */
export default async function ApprovalsPage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  const isAdmin = user.role === 'Admin';
  const [requests, settings] = await Promise.all([getChangeRequests(user), isAdmin ? getApprovalSettings() : Promise.resolve(null)]);
  return <ApprovalsView isAdmin={isAdmin} userId={user.id} requests={requests} settings={settings} />;
}
