'use client';

import { useState } from 'react';
import { Eye, EyeOff, LogIn, Wrench } from 'lucide-react';
import { login } from '@/actions/auth';
import { GARAGE } from '@/lib/config';
import { inputCls, labelCls } from '@/components/ui';

/** Sign-in only. New users are created by an Admin in Settings → System Users. */
export function LoginView({ next }: { next: string }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setPending(true);
    try {
      const res = await login(username, password);
      if (!res.ok) return setError(res.error);
      // Full reload so the menu and privileges load for this user.
      window.location.href = next || '/';
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
            <Wrench className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg leading-tight font-bold text-slate-900">{GARAGE.shortName}</h1>
            <p className="text-xs text-slate-500">Sign in to continue</p>
          </div>
        </div>

        <div>
          <label className={labelCls}>Username</label>
          <input
            required
            autoFocus
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={`${inputCls} lowercase`}
          />
        </div>
        <div>
          <label className={labelCls}>Password</label>
          <div className="relative">
            <input
              required
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`${inputCls} pr-9`}
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShow((s) => !s)}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}

        <button
          type="submit"
          disabled={pending}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          <LogIn className="h-4 w-4" /> {pending ? 'Please wait…' : 'Sign In'}
        </button>
        <p className="text-center text-[11px] text-slate-400">No account? Ask your Admin to create one.</p>
      </form>
    </div>
  );
}
