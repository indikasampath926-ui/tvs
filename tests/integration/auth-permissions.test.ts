import { beforeEach, describe, expect, it } from 'vitest';
import { login, logout } from '@/actions/auth';
import { createSystemUser, saveUserPrivileges, setSystemUserActive, updateSystemUser, type NewUserInput } from '@/actions/users';
import { addServiceCategory } from '@/actions/service-categories';
import { getSessionUser } from '@/lib/session';
import { execute } from '@/lib/db';
import { PASSWORD, fails, ok, one, resetDb, sessionCookie, signInAs, signOut, type TestUsers } from './helpers';

let u: TestUsers;
beforeEach(async () => {
  u = await resetDb();
});

describe('sign in / sign out', () => {
  it('signs in with the right password and sets the session cookie', async () => {
    ok(await login('cashier', PASSWORD));
    expect(sessionCookie()).toBeTruthy();
    const me = await getSessionUser();
    expect(me).toMatchObject({ username: 'cashier', role: 'Cashier' });
    const row = await one<{ last: string | null }>('SELECT last_login_at AS last FROM users WHERE id = ?', [u.cashier]);
    expect(row.last).not.toBeNull();
  });

  it('is case-insensitive for the username', async () => {
    ok(await login('CASHIER', PASSWORD));
  });

  it('rejects a wrong password or unknown user with the same message', async () => {
    fails(await login('cashier', 'wrong-pass1'), 'Wrong username or password.');
    fails(await login('nobody', PASSWORD), 'Wrong username or password.');
    expect(sessionCookie()).toBeUndefined();
  });

  it('blocks a disabled user', async () => {
    await execute('UPDATE users SET is_active = 0 WHERE id = ?', [u.cashier]);
    fails(await login('cashier', PASSWORD), /disabled/);
  });

  it('a disabled user is signed out on the next request', async () => {
    signInAs(u.cashier);
    expect(await getSessionUser()).not.toBeNull();
    await execute('UPDATE users SET is_active = 0 WHERE id = ?', [u.cashier]);
    expect(await getSessionUser()).toBeNull();
  });

  it('sign out clears the cookie', async () => {
    signInAs(u.cashier);
    ok(await logout());
    expect(sessionCookie()).toBeUndefined();
  });
});

describe('creating users (Settings → System Users)', () => {
  const newUser = (over: Partial<NewUserInput> = {}): NewUserInput => ({ name: 'Ruwan', username: 'ruwan', role: 'Cashier', password: 'Ruwan1234', ...over });

  it('an Admin creates a user, who can then sign in', async () => {
    signInAs(u.admin);
    ok(await createSystemUser(newUser()));
    signOut();
    ok(await login('ruwan', 'Ruwan1234'));
    fails(await createSystemUser(newUser({ username: 'ruwan2' })), /privilege/); // a Cashier cannot add users
  });

  it('Managers and signed-out visitors cannot create users by default', async () => {
    signInAs(u.manager);
    fails(await createSystemUser(newUser()), /privilege/);
    signOut();
    fails(await createSystemUser(newUser()), /sign in again/);
  });

  it('enforces username and password rules', async () => {
    signInAs(u.admin);
    fails(await createSystemUser(newUser({ password: 'short1' })), /at least 8/);
    fails(await createSystemUser(newUser({ password: 'onlyletters' })), /letters and numbers/);
    fails(await createSystemUser(newUser({ username: 'cashier' })), /already taken/);
  });

  it('only an Admin can create another Admin, even with the Add Users privilege', async () => {
    signInAs(u.admin);
    ok(await saveUserPrivileges(u.manager, { users: ['view', 'add'] }));
    signInAs(u.manager);
    ok(await createSystemUser(newUser()));
    fails(await createSystemUser(newUser({ username: 'boss', role: 'Admin' })), /Only an Admin/);
  });
});

describe('privileges are enforced on the server', () => {
  it('signed-out calls are refused', async () => {
    signOut();
    fails(await addServiceCategory('Wheel Alignment'), /sign in again/);
  });

  it('role defaults: Cashier cannot change Settings, Manager can', async () => {
    signInAs(u.cashier);
    fails(await addServiceCategory('Wheel Alignment'), /"Add" privilege for Settings/);
    signInAs(u.manager);
    ok(await addServiceCategory('Wheel Alignment'));
  });

  it('custom privileges from an Admin take effect immediately', async () => {
    signInAs(u.admin);
    ok(await saveUserPrivileges(u.cashier, { settings: ['view', 'add'] }));
    signInAs(u.cashier);
    ok(await addServiceCategory('Wheel Alignment'));

    signInAs(u.admin);
    ok(await saveUserPrivileges(u.cashier, null)); // back to Cashier defaults
    signInAs(u.cashier);
    fails(await addServiceCategory('Tyre Change'), /privilege/);
  });

  it('only an Admin can change privileges or give the Admin role', async () => {
    signInAs(u.admin);
    ok(await saveUserPrivileges(u.manager, { users: ['view', 'add', 'edit'], dashboard: ['view'] }));
    signInAs(u.manager);
    fails(await saveUserPrivileges(u.cashier, { jobs: ['view', 'delete'] }), /Only an Admin/);
    fails(await updateSystemUser(u.manager, { name: 'Test Manager', role: 'Admin' }), /Only an Admin/);
  });

  it('Admins always have every privilege', async () => {
    signInAs(u.admin);
    fails(await saveUserPrivileges(u.admin, {}), /always have every privilege/);
  });

  it('the last active Admin cannot be disabled', async () => {
    signInAs(u.admin);
    fails(await setSystemUserActive(u.admin, false), /At least one active Admin/);
  });

  it('activity is recorded against the signed-in user', async () => {
    signInAs(u.manager);
    ok(await addServiceCategory('Wheel Alignment'));
    const log = await one<{ who: string }>(`SELECT performed_by AS who FROM activity_logs ORDER BY id DESC LIMIT 1`);
    expect(log.who).toBe('Test Manager');
  });
});
