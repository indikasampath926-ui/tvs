import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { getSessionUser, homePathFor } from '@/lib/session';

export default async function NoAccessPage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  const home = homePathFor(user.permissions);
  return (
    <div className="mx-auto mt-16 max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <ShieldAlert className="mx-auto h-10 w-10 text-amber-500" />
      <h2 className="mt-3 text-lg font-semibold text-slate-900">No access</h2>
      <p className="mt-1 text-sm text-slate-500">
        You don&apos;t have the privilege to open this page. Ask an Admin to allow it in Settings → System Users → Privileges.
      </p>
      {home !== '/no-access' && (
        <Link href={home} className="mt-5 inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
          Go to my start page
        </Link>
      )}
    </div>
  );
}
