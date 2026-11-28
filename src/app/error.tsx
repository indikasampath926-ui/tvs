'use client';

import { TriangleAlert } from 'lucide-react';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl rounded-xl border border-rose-200 bg-white p-6 shadow-2xs">
      <div className="flex items-start gap-3">
        <div className="rounded-lg bg-rose-50 p-2 text-rose-600">
          <TriangleAlert className="h-5 w-5" />
        </div>
        <div className="space-y-2 text-sm">
          <h2 className="font-semibold text-slate-900">Could not load this page</h2>
          <p className="text-slate-600">
            This usually means the MySQL database is not reachable or has not been set up yet.
          </p>
          <ol className="list-decimal space-y-1 pl-5 text-xs text-slate-600">
            <li>Make sure MySQL 8 is running.</li>
            <li>
              Check <code className="rounded bg-slate-100 px-1">DB_HOST</code>, <code className="rounded bg-slate-100 px-1">DB_USER</code>,{' '}
              <code className="rounded bg-slate-100 px-1">DB_PASSWORD</code> and <code className="rounded bg-slate-100 px-1">DB_NAME</code> in{' '}
              <code className="rounded bg-slate-100 px-1">.env.local</code>.
            </li>
            <li>
              Run <code className="rounded bg-slate-100 px-1">npm run db:reset</code> to create the tables and demo data.
            </li>
          </ol>
          {error.digest && <p className="text-[11px] text-slate-400">Error reference: {error.digest}</p>}
          <button onClick={reset} className="mt-2 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800">
            Try again
          </button>
        </div>
      </div>
    </div>
  );
}
