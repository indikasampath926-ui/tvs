'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, id, oneOf, runAction, text } from '@/lib/action-utils';
import { BANK_CATEGORY_KINDS, BANK_CATEGORY_KIND_LABELS, type BankCategoryKind } from '@/lib/types';
import { holdForApproval } from '@/lib/approvals';

/**
 * Settings → Bank Categories: what a Bank Ledger entry was for.
 *  - income: deposits that are earnings (counted in net profit)
 *  - expense: withdrawals that are costs (counted in net profit)
 *  - drawings: the owner taking money out (not counted in profit or expenses)
 */

const clean = (name: string, kind: BankCategoryKind) => ({
  name: text(name, 'Category name', { required: true, max: 60 }),
  kind: oneOf(kind, BANK_CATEGORY_KINDS, 'category type'),
});

async function assertUnique(name: string, exceptId = 0) {
  const [dup] = await query('SELECT 1 FROM bank_withdrawal_categories WHERE name = ? AND id <> ?', [name, exceptId]);
  if (dup) throw new UserError(`"${name}" is already in the list.`);
}

async function getCategory(categoryId: number) {
  const [c] = await query<{ id: number; name: string; kind: BankCategoryKind }>('SELECT id, name, kind FROM bank_withdrawal_categories WHERE id = ?', [
    id(categoryId, 'Category'),
  ]);
  if (!c) throw new UserError('Category not found.');
  return c;
}

export async function addBankCategory(name: string, kind: BankCategoryKind) {
  return runAction(async () => {
    await requirePermission('settings', 'add');
    const c = clean(name, kind);
    await assertUnique(c.name);
    await execute('INSERT INTO bank_withdrawal_categories (name, kind) VALUES (?, ?)', [c.name, c.kind]);
    await logActivity(undefined, 'Settings', `Added Bank Ledger category "${c.name}" (${BANK_CATEGORY_KIND_LABELS[c.kind]})`);
    return `"${c.name}" added`;
  });
}

/**
 * Renaming also renames it on the entries already filed under it. A category in use can switch between Expense and
 * Owner Drawings (both withdrawals) but not to/from Income, which is for deposits.
 */
export async function updateBankCategory(categoryId: number, name: string, kind: BankCategoryKind) {
  return runAction(async () => {
    await requirePermission('settings', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('bank-categories.updateBankCategory', [categoryId, name, kind]);
    if (held) return held;
    const old = await getCategory(categoryId);
    const c = clean(name, kind);
    await assertUnique(c.name, old.id);
    if ((old.kind === 'income') !== (c.kind === 'income')) {
      const [used] = await query<{ n: number }>('SELECT COUNT(*) AS n FROM bank_transactions WHERE category = ?', [old.name]);
      if (Number(used?.n))
        throw new UserError(
          `"${old.name}" is used by ${used.n} ${old.kind === 'income' ? 'deposit' : 'withdrawal'}${Number(used.n) === 1 ? '' : 's'} — it can't become ${
            c.kind === 'income' ? 'Income' : 'a withdrawal category'
          }. Add a new category instead.`,
        );
    }
    await withTransaction(async (conn) => {
      await execute('UPDATE bank_withdrawal_categories SET name = ?, kind = ? WHERE id = ?', [c.name, c.kind, old.id], conn);
      if (c.name !== old.name) await execute('UPDATE bank_transactions SET category = ? WHERE category = ?', [c.name, old.name], conn);
      await logActivity(
        conn,
        'Settings',
        `Updated Bank Ledger category "${old.name}" (${BANK_CATEGORY_KIND_LABELS[old.kind]}) to "${c.name}" (${BANK_CATEGORY_KIND_LABELS[c.kind]})`,
      );
    });
    return `"${c.name}" saved`;
  });
}

/** Only a category no entry uses can be deleted. */
export async function deleteBankCategory(categoryId: number) {
  return runAction(async () => {
    await requirePermission('settings', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('bank-categories.deleteBankCategory', [categoryId]);
    if (held) return held;
    const c = await getCategory(categoryId);
    const [used] = await query<{ n: number }>('SELECT COUNT(*) AS n FROM bank_transactions WHERE category = ?', [c.name]);
    if (Number(used?.n)) throw new UserError(`"${c.name}" is used by ${used.n} entr${Number(used.n) === 1 ? 'y' : 'ies'} — rename it instead.`);
    await execute('DELETE FROM bank_withdrawal_categories WHERE id = ?', [c.id]);
    await logActivity(undefined, 'Settings', `Deleted Bank Ledger category "${c.name}"`);
    return `"${c.name}" deleted`;
  });
}
