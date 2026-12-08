'use server';

import { cookies } from 'next/headers';
import { execute, logActivity, query } from '@/lib/db';
import { UserError, runAction, text } from '@/lib/action-utils';
import { verifyPassword } from '@/lib/password';
import { SESSION_COOKIE, SESSION_MAX_AGE, createSessionToken } from '@/lib/session-token';
import { getSessionUser } from '@/lib/session';

async function startSession(userId: number) {
  (await cookies()).set(SESSION_COOKIE, createSessionToken(userId), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE,
  });
}

/** Sign in with a System User's username and password. */
export async function login(username: string, password: string) {
  return runAction(async () => {
    const uname = text(username, 'Username', { required: true, max: 50 }).toLowerCase();
    const pw = typeof password === 'string' ? password : '';
    const [u] = await query<{ id: number; name: string; hash: string; isActive: number }>(
      'SELECT id, full_name AS name, password_hash AS hash, is_active AS isActive FROM users WHERE username = ?',
      [uname],
    );
    // Same message for unknown user and wrong password.
    if (!u || !pw || !(await verifyPassword(pw, u.hash))) throw new UserError('Wrong username or password.');
    if (!u.isActive) throw new UserError('This user is disabled. Ask an Admin to activate it.');
    await startSession(u.id);
    await execute('UPDATE users SET last_login_at = NOW() WHERE id = ?', [u.id]);
    await logActivity(undefined, 'Settings', `${u.name} signed in`, u.name);
    return `Welcome, ${u.name}`;
  });
}

export async function logout() {
  return runAction(async () => {
    const user = await getSessionUser();
    (await cookies()).delete(SESSION_COOKIE);
    if (user) await logActivity(undefined, 'Settings', `${user.name} signed out`, user.name);
    return 'Signed out';
  });
}
