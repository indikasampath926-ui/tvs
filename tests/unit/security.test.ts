import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanPermissions, explicitPermissions, hasPerm, moduleForPath, resolvePermissions, ROLE_DEFAULTS } from '@/lib/permissions';
import { createSessionToken, readSessionToken } from '@/lib/session-token';
import { hashPassword, verifyPassword } from '@/lib/password';

describe('privileges', () => {
  it('Admin always has everything, even with stored privileges', () => {
    const p = resolvePermissions('Admin', JSON.stringify({ jobs: ['view'] }));
    expect(hasPerm(p, 'jobs', 'delete')).toBe(true);
    expect(hasPerm(p, 'users', 'edit')).toBe(true);
  });
  it('uses the role defaults until privileges are saved', () => {
    const cashier = resolvePermissions('Cashier', null);
    expect(cashier).toEqual(ROLE_DEFAULTS.Cashier);
    expect(hasPerm(cashier, 'jobs', 'add')).toBe(true);
    expect(hasPerm(cashier, 'jobs', 'delete')).toBe(false);
    expect(hasPerm(cashier, 'payroll')).toBe(false);
  });
  it('Manager gets everything except System Users', () => {
    const m = resolvePermissions('Manager', null);
    expect(hasPerm(m, 'customers', 'delete')).toBe(true);
    expect(hasPerm(m, 'users')).toBe(false);
  });
  it('saved privileges replace the defaults', () => {
    const p = resolvePermissions('Cashier', JSON.stringify({ jobs: ['view', 'delete'] }));
    expect(hasPerm(p, 'jobs', 'delete')).toBe(true);
    expect(hasPerm(p, 'customers')).toBe(false);
  });
  it('new sections follow the one they came from for privileges saved before they existed', () => {
    const p = resolvePermissions('Cashier', JSON.stringify({ inventory: ['view', 'edit'], payroll: ['view'] }));
    expect(p.purchases).toEqual(['view', 'edit', 'delete']);
    expect(p.attendance).toEqual(['view']);
    expect(p.parts_incentive).toEqual(['view']);
    expect(hasPerm(p, 'bank')).toBe(false);
  });
  it('privileges saved now list every section, so unticked new sections stay off', () => {
    const saved = explicitPermissions({ inventory: ['view', 'edit'] });
    expect(saved.purchases).toEqual([]);
    const p = resolvePermissions('Cashier', JSON.stringify(saved));
    expect(hasPerm(p, 'inventory', 'edit')).toBe(true);
    expect(hasPerm(p, 'purchases')).toBe(false);
  });
  it('the new pages map to their own sections', () => {
    expect(moduleForPath('/inventory/purchases')).toBe('purchases');
    expect(moduleForPath('/payroll/attendance')).toBe('attendance');
    expect(moduleForPath('/payroll/parts-incentive')).toBe('parts_incentive');
    expect(moduleForPath('/bank-ledger')).toBe('bank');
    expect(moduleForPath('/payroll')).toBe('payroll');
  });
  it('broken JSON falls back to the role defaults', () => {
    expect(resolvePermissions('Mechanic', '{oops')).toEqual(ROLE_DEFAULTS.Mechanic);
  });
  it('cleanPermissions drops unknown sections/actions and adds View', () => {
    expect(cleanPermissions({ jobs: ['delete', 'hack'], nope: ['view'], reports: ['delete'] })).toEqual({ jobs: ['view', 'delete'] });
    expect(cleanPermissions(null)).toEqual({});
  });
  it('maps pages to sections (longest path wins)', () => {
    expect(moduleForPath('/')).toBe('dashboard');
    expect(moduleForPath('/job-cards')).toBe('jobs');
    expect(moduleForPath('/settings/users')).toBe('users');
    expect(moduleForPath('/settings/bike-models')).toBe('settings');
    expect(moduleForPath('/customers/12')).toBe('customers');
    expect(moduleForPath('/unknown')).toBeNull();
  });
});

describe('session token', () => {
  afterEach(() => vi.useRealTimers());

  it('round-trips the user id', () => {
    expect(readSessionToken(createSessionToken(42))).toBe(42);
  });
  it('rejects tampered, malformed and empty tokens', () => {
    const t = createSessionToken(42);
    const [data, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ u: 1, e: 9999999999 })).toString('base64url');
    expect(readSessionToken(`${forged}.${sig}`)).toBeNull();
    expect(readSessionToken(`${data}.${sig.slice(0, -2)}xx`)).toBeNull();
    expect(readSessionToken('abc')).toBeNull();
    expect(readSessionToken(undefined)).toBeNull();
  });
  it('expires after 7 days', () => {
    const t = createSessionToken(5);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 8 * 24 * 3600 * 1000);
    expect(readSessionToken(t)).toBeNull();
  });
});

describe('password hashing', () => {
  it('verifies the right password only', async () => {
    const h = await hashPassword('Secret123');
    expect(h.startsWith('scrypt$')).toBe(true);
    await expect(verifyPassword('Secret123', h)).resolves.toBe(true);
    await expect(verifyPassword('secret123', h)).resolves.toBe(false);
  });
  it('salts every hash', async () => {
    expect(await hashPassword('same1234')).not.toBe(await hashPassword('same1234'));
  });
  it('rejects unknown hash formats', async () => {
    await expect(verifyPassword('x', 'md5$abc')).resolves.toBe(false);
  });
});
