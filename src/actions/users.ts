'use server';

import { execute, logActivity, query } from '@/lib/db';
import { UserError, id, oneOf, runAction, text } from '@/lib/action-utils';
import { hashPassword } from '@/lib/password';
import { USER_ROLES, type UserRole } from '@/lib/types';
import { cleanPermissions, type Permissions } from '@/lib/permissions';
import { requirePermission } from '@/lib/session';

export interface NewUserInput {
  name: string;
  username: string;
  email?: string;
  phone?: string;
  role: UserRole;
  password: string;
}

const MIN_PASSWORD = 8;

function cleanUsername(v: unknown): string {
  const u = text(v, 'Username', { required: true, max: 50 }).toLowerCase();
  if (!/^[a-z0-9._-]{3,50}$/.test(u)) throw new UserError('Username must be 3–50 characters: letters, numbers, dot, dash or underscore.');
  return u;
}

function cleanPassword(v: unknown): string {
  const p = typeof v === 'string' ? v : '';
  if (p.length < MIN_PASSWORD) throw new UserError(`Password must be at least ${MIN_PASSWORD} characters.`);
  if (p.length > 200) throw new UserError('Password is too long.');
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) throw new UserError('Password must contain both letters and numbers.');
  return p;
}

function cleanEmail(v: unknown): string | null {
  const e = text(v, 'Email', { max: 120 });
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new UserError('Enter a valid email address.');
  return e || null;
}

async function getUser(userId: number) {
  const [u] = await query<{ id: number; name: string; username: string; role: UserRole; isActive: number }>(
    'SELECT id, full_name AS name, username, role, is_active AS isActive FROM users WHERE id = ?',
    [id(userId, 'User')],
  );
  if (!u) throw new UserError('User not found.');
  return u;
}

/** Never allow the system to end up with no active Admin. */
async function assertKeepsAnAdmin(userId: number) {
  const [{ n }] = await query<{ n: number }>(`SELECT COUNT(*) AS n FROM users WHERE role = 'Admin' AND is_active = 1 AND id <> ?`, [userId]);
  if (Number(n) === 0) throw new UserError('At least one active Admin user is required.');
}

export async function createSystemUser(input: NewUserInput) {
  return runAction(async () => {
    await requirePermission('users', 'add');
    const name = text(input.name, 'Full name', { required: true, max: 120 });
    const username = cleanUsername(input.username);
    const role = oneOf(input.role, USER_ROLES, 'role');
    const password = cleanPassword(input.password);
    if (role === 'Admin' && (await requirePermission('users', 'add')).role !== 'Admin') throw new UserError('Only an Admin can create Admin users.');

    const [taken] = await query('SELECT 1 FROM users WHERE username = ?', [username]);
    if (taken) throw new UserError(`Username "${username}" is already taken.`);

    await execute('INSERT INTO users (full_name, username, email, phone, role, password_hash) VALUES (?, ?, ?, ?, ?, ?)', [
      name,
      username,
      cleanEmail(input.email),
      text(input.phone, 'Phone', { max: 20 }) || null,
      role,
      await hashPassword(password),
    ]);
    await logActivity(undefined, 'Settings', `Created system user ${name} (@${username}, ${role})`);
    return `User @${username} created`;
  });
}

export async function updateSystemUser(userId: number, input: Omit<NewUserInput, 'username' | 'password'>) {
  return runAction(async () => {
    await requirePermission('users', 'edit');
    const u = await getUser(userId);
    const name = text(input.name, 'Full name', { required: true, max: 120 });
    const role = oneOf(input.role, USER_ROLES, 'role');
    if ((u.role === 'Admin') !== (role === 'Admin') && (await requirePermission('users', 'edit')).role !== 'Admin')
      throw new UserError('Only an Admin can give or remove the Admin role.');
    if (u.role === 'Admin' && role !== 'Admin' && u.isActive) await assertKeepsAnAdmin(u.id);
    await execute('UPDATE users SET full_name = ?, email = ?, phone = ?, role = ? WHERE id = ?', [
      name,
      cleanEmail(input.email),
      text(input.phone, 'Phone', { max: 20 }) || null,
      role,
      u.id,
    ]);
    await logActivity(undefined, 'Settings', `Updated system user @${u.username}${role !== u.role ? ` (role ${u.role} → ${role})` : ''}`);
    return `Updated @${u.username}`;
  });
}

export async function setSystemUserActive(userId: number, active: boolean) {
  return runAction(async () => {
    await requirePermission('users', 'edit');
    const u = await getUser(userId);
    if (!active && u.role === 'Admin') await assertKeepsAnAdmin(u.id);
    await execute('UPDATE users SET is_active = ? WHERE id = ?', [active ? 1 : 0, u.id]);
    await logActivity(undefined, 'Settings', `${active ? 'Activated' : 'Deactivated'} system user @${u.username}`);
    return `@${u.username} ${active ? 'activated' : 'deactivated'}`;
  });
}

export async function resetSystemUserPassword(userId: number, password: string) {
  return runAction(async () => {
    await requirePermission('users', 'edit');
    const u = await getUser(userId);
    await execute('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(cleanPassword(password)), u.id]);
    await logActivity(undefined, 'Settings', `Reset password for system user @${u.username}`);
    return `Password reset for @${u.username}`;
  });
}

/** True when no active Admin exists yet — the sign-in page then offers to create the first one. */
export async function needsFirstAdmin(): Promise<boolean> {
  const [{ n }] = await query<{ n: number }>(`SELECT COUNT(*) AS n FROM users WHERE role = 'Admin' AND is_active = 1`);
  return Number(n) === 0;
}

/** One-time setup: create the first Admin (only while there is no active Admin). */
export async function createFirstAdmin(input: { name: string; username: string; password: string }) {
  return runAction(async () => {
    if (!(await needsFirstAdmin())) throw new UserError('An Admin user already exists — sign in instead.');
    const name = text(input.name, 'Full name', { required: true, max: 120 });
    const username = cleanUsername(input.username);
    const password = cleanPassword(input.password);
    const [taken] = await query('SELECT 1 FROM users WHERE username = ?', [username]);
    if (taken) throw new UserError(`Username "${username}" is already taken.`);
    await execute(`INSERT INTO users (full_name, username, role, password_hash) VALUES (?, ?, 'Admin', ?)`, [name, username, await hashPassword(password)]);
    await logActivity(undefined, 'Settings', `Created the first Admin user ${name} (@${username})`, name);
    return `Admin @${username} created — signing in…`;
  });
}

/** Admin only: tick a user's own privileges (null = go back to the role's defaults). */
export async function saveUserPrivileges(userId: number, permissions: Permissions | null) {
  return runAction(async () => {
    const me = await requirePermission('users', 'edit');
    if (me.role !== 'Admin') throw new UserError('Only an Admin can change privileges.');
    const u = await getUser(userId);
    if (u.role === 'Admin') throw new UserError('Admins always have every privilege.');
    const clean = permissions === null ? null : JSON.stringify(cleanPermissions(permissions));
    await execute('UPDATE users SET permissions = ? WHERE id = ?', [clean, u.id]);
    await logActivity(undefined, 'Settings', `${clean === null ? 'Reset to role defaults' : 'Updated'} privileges for @${u.username}`);
    return `Privileges saved for @${u.username}`;
  });
}
