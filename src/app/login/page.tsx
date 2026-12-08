import { redirect } from 'next/navigation';
import { getSessionUser, homePathFor } from '@/lib/session';
import { LoginView } from './LoginView';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const user = await getSessionUser();
  if (user) redirect(homePathFor(user.permissions));
  // Only same-site paths are followed after sign-in.
  const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '';
  return <LoginView next={safeNext} />;
}
