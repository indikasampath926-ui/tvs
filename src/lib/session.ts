// Server-only: the signed-in user and their privileges.
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { query } from './db';
import { UserError } from './action-utils';
import { MODULES, PERM_ACTION_LABELS, hasPerm, resolvePermissions, type ModuleKey, type PermAction, type Permissions } from './permissions';
import { SESSION_COOKIE, readSessionToken } from './session-token';
import type { UserRole } from './types';

export interface SessionUser {
  id: number;
  name: string;
  username: string;
  role: UserRole;
  permissions: Permissions;
}

/** The signed-in, active user (once per request) — or null. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  let token: string | undefined;
  try {
    token = (await cookies()).get(SESSION_COOKIE)?.value;
  } catch {
    return null; // outside a request
  }
  const userId = readSessionToken(token);
  if (!userId) return null;
  const [u] = await query<{ id: number; name: string; username: string; role: UserRole; permissions: string | null }>(
    'SELECT id, full_name AS name, username, role, permissions FROM users WHERE id = ? AND is_active = 1',
    [userId],
  );
  if (!u) return null;
  return { id: u.id, name: u.name, username: u.username, role: u.role, permissions: resolvePermissions(u.role, u.permissions) };
});

/** For server actions: throws a friendly error unless the signed-in user has this privilege. */
export async function requirePermission(module: ModuleKey, action: PermAction): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new UserError('Your session has ended — please sign in again.');
  if (!hasPerm(user.permissions, module, action)) {
    const label = MODULES.find((m) => m.key === module)?.label.replace(/ \(.*\)$/, '') ?? module;
    throw new UserError(`You don't have the "${PERM_ACTION_LABELS[action]}" privilege for ${label}. Ask an Admin to allow it.`);
  }
  return user;
}

/** For pages: sign-in page if signed out; "no access" page without the View privilege. */
export async function requirePage(module: ModuleKey): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  // Someone without the Dashboard goes straight to the first page they may open.
  if (!hasPerm(user.permissions, module, 'view')) redirect(module === 'dashboard' ? homePathFor(user.permissions) : '/no-access');
  return user;
}

/** First page this user may open (for after sign-in and the "no access" page). */
export function homePathFor(perms: Permissions): string {
  return MODULES.find((m) => hasPerm(perms, m.key, 'view'))?.path ?? '/no-access';
}
