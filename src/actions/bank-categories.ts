'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, id, runAction, text } from '@/lib/action-utils';

/** Settings → Bank Categories: what a Bank Ledger withdrawal was for (e.g. Bank Charges, Loan Payment). */

const cleanName = (name: string) => text(name, 'Category name', { required: true, max: 60 });

async function assertUnique(name: string, exceptId = 0) {
  const [dup] = await query('SELECT 1 FROM bank_withdrawal_categories WHERE name = ? AND id <> ?', [name, exceptId]);
  if (dup) throw new UserError(`"${name}" is already in the list.`);
}

async function getCategory(categoryId: number) {
  const [c] = await query<{ id: number; name: string }>('SELECT id, name FROM bank_withdrawal_categories WHERE id = ?', [id(categoryId, 'Category')]);
  if (!c) throw new UserError('Category not found.');
  return c;
}

export async function addBankCategory(name: string) {
  return runAction(async () => {
    await requirePermission('settings', 'add');
    const n = cleanName(name);
    await assertUnique(n);
    await execute('INSERT INTO bank_withdrawal_categories (name) VALUES (?)', [n]);
    await logActivity(undefined, 'Settings', `Added Bank Ledger withdrawal category "${n}"`);
    return `"${n}" added`;
  });
}

/** Renaming also renames it on the withdrawals already filed under it. */
export async function updateBankCategory(categoryId: number, name: string) {
  return runAction(async () => {
    await requirePermission('settings', 'edit');
    const c = await getCategory(categoryId);
    const n = cleanName(name);
    await assertUnique(n, c.id);
    await withTransaction(async (conn) => {
      await execute('UPDATE bank_withdrawal_categories SET name = ? WHERE id = ?', [n, c.id], conn);
      await execute('UPDATE bank_transactions SET category = ? WHERE category = ?', [n, c.name], conn);
      await logActivity(conn, 'Settings', `Renamed Bank Ledger withdrawal category "${c.name}" to "${n}"`);
    });
    return `"${c.name}" renamed to "${n}"`;
  });
}

/** Only a category no withdrawal uses can be deleted. */
export async function deleteBankCategory(categoryId: number) {
  return runAction(async () => {
    await requirePermission('settings', 'delete');
    const c = await getCategory(categoryId);
    const [used] = await query<{ n: number }>('SELECT COUNT(*) AS n FROM bank_transactions WHERE category = ?', [c.name]);
    if (Number(used?.n)) throw new UserError(`"${c.name}" is used by ${used.n} withdrawal${Number(used.n) === 1 ? '' : 's'} — rename it instead.`);
    await execute('DELETE FROM bank_withdrawal_categories WHERE id = ?', [c.id]);
    await logActivity(undefined, 'Settings', `Deleted Bank Ledger withdrawal category "${c.name}"`);
    return `"${c.name}" deleted`;
  });
}
