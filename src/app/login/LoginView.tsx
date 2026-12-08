'use client';

import { useState } from 'react';
import { Eye, EyeOff, LogIn, ShieldCheck, Wrench } from 'lucide-react';
import { login } from '@/actions/auth';
import { createFirstAdmin } from '@/actions/users';
import { inputCls, labelCls } from '@/components/ui';

export function LoginView({ setup, next }: { setup: boolean; next: string }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (setup && password !== confirm) return setError('Passwords do not match.');
    setPending(true);
    try {
      if (setup) {
        const made = await createFirstAdmin({ name, username, password });
        if (!made.ok) return setError(made.error);
      }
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
            <h1 className="text-lg leading-tight font-bold text-slate-900">MotoCare Pro</h1>
            <p className="text-xs text-slate-500">{setup ? 'First-time setup' : 'Sign in to continue'}</p>
          </div>
        </div>

        {setup && (
          <p className="flex gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            No Admin user exists yet. Create the first Admin — it has every privilege and can set privileges for other users.
          </p>
        )}

        {setup && (
          <div>
            <label className={labelCls}>Full Name</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Indika Sampath" className={inputCls} />
          </div>
        )}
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
              autoComplete={setup ? 'new-password' : 'current-password'}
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
          {setup && <p className="mt-1 text-[11px] text-slate-500">At least 8 characters, with letters and numbers.</p>}
        </div>
        {setup && (
          <div>
            <label className={labelCls}>Confirm Password</label>
            <input
              required
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={inputCls}
            />
          </div>
        )}

        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}

        <button
          type="submit"
          disabled={pending}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          <LogIn className="h-4 w-4" /> {pending ? 'Please wait…' : setup ? 'Create Admin & Sign In' : 'Sign In'}
        </button>
      </form>
    </div>
  );
}
