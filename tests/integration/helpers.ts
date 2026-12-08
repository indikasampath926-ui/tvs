// Shared helpers for integration tests: fresh data, sign-in as a role, quick fixtures, result checks.
import { expect } from 'vitest';
import { execute, pool, query } from '@/lib/db';
import { hashPassword } from '@/lib/password';
import { SESSION_COOKIE, createSessionToken } from '@/lib/session-token';
import { isoDate } from '@/lib/format';
import type { ActionResult, UserRole } from '@/lib/types';

const jar = () => (globalThis as { __testCookies?: Map<string, string> }).__testCookies!;

export const today = () => isoDate();
export const tomorrow = () => isoDate(1);

export const PASSWORD = 'Test1234';
export type TestUsers = { admin: number; manager: number; cashier: number; mechanic: number };

/** Empties every table, then adds the standard cash categories and one user per role (password: Test1234). */
export async function resetDb(): Promise<TestUsers> {
  const tables = await query<{ t: string }>('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE()');
  const conn = await pool.getConnection();
  try {
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const { t } of tables) await conn.query(`TRUNCATE TABLE \`${t}\``);
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    conn.release();
  }
  await execute(`INSERT INTO cash_categories (name, flow, is_expense, can_be_due) VALUES
    ('Expense', 'out', 1, 1), ('Bank Deposit', 'out', 0, 0), ('Supplier Payment', 'out', 0, 1),
    ('Cash In / Top-up', 'in', 0, 0), ('Cash Handover', 'out', 0, 0), ('Other', 'out', 0, 1)`);
  const hash = await hashPassword(PASSWORD);
  const add = async (username: string, role: UserRole) =>
    (await execute('INSERT INTO users (full_name, username, role, password_hash) VALUES (?, ?, ?, ?)', [`Test ${role}`, username, role, hash])).insertId;
  const users = {
    admin: await add('admin', 'Admin'),
    manager: await add('manager', 'Manager'),
    cashier: await add('cashier', 'Cashier'),
    mechanic: await add('mechanic', 'Mechanic'),
  };
  signOut();
  return users;
}

export function signInAs(userId: number) {
  jar().set(SESSION_COOKIE, createSessionToken(userId));
}
export function signOut() {
  jar().delete(SESSION_COOKIE);
}
export const sessionCookie = () => jar().get(SESSION_COOKIE);

/** Asserts the action succeeded and returns its message. */
export function ok(res: ActionResult): string {
  if (!res.ok) throw new Error(`Expected success, got error: ${res.error}`);
  return res.message;
}
/** Asserts the action failed with a matching message. */
export function fails(res: ActionResult, message: RegExp | string) {
  expect(res.ok, res.ok ? `Expected an error but got: ${res.message}` : '').toBe(false);
  if (!res.ok) expect(res.error).toMatch(message);
}

export async function addPartFixture(name = 'Engine Oil 1L', price = 2500, stock = 10, cost = 1800) {
  const sku = `T-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  return (
    await execute(
      'INSERT INTO inventory_parts (sku, part_name, category, cost_price, selling_price, stock_qty, min_stock_alert) VALUES (?, ?, ?, ?, ?, ?, 2)',
      [sku, name, 'Oils', cost, price, stock],
    )
  ).insertId;
}
export async function addStaffFixture(name = 'Saman Kumara') {
  return (await execute(`INSERT INTO staff (full_name, role, base_salary, overtime_rate) VALUES (?, 'Mechanic', 45000, 250)`, [name])).insertId;
}
export async function addSupplierFixture(name = 'Lanka Spares') {
  return (await execute('INSERT INTO suppliers (name) VALUES (?)', [name])).insertId;
}

export async function stockOf(partId: number) {
  const [p] = await query<{ stock: number }>('SELECT stock_qty AS stock FROM inventory_parts WHERE id = ?', [partId]);
  return Number(p.stock);
}
export async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const [row] = await query<T>(sql, params);
  return row;
}
