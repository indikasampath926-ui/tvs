'use server';

import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, id, oneOf, runAction, text } from '@/lib/action-utils';

export interface CashCategoryInput {
  name: string;
  flow: 'in' | 'out';
  isExpense?: boolean;
  canBeDue?: boolean;
}

function clean(input: CashCategoryInput) {
  const flow = oneOf(input.flow, ['in', 'out'] as const, 'direction');
  return {
    name: text(input.name, 'Category name', { required: true, max: 40 }),
    flow,
    // Cash coming in is never an expense and never "due later".
    isExpense: flow === 'out' && !!input.isExpense,
    canBeDue: flow === 'out' && !!input.canBeDue,
  };
}

async function assertUnique(name: string, exceptId = 0) {
  const [dup] = await query('SELECT 1 FROM cash_categories WHERE name = ? AND id <> ?', [name, exceptId]);
  if (dup) throw new UserError(`"${name}" is already in the list.`);
}

export async function addCashCategory(input: CashCategoryInput) {
  return runAction(async () => {
    const c = clean(input);
    await assertUnique(c.name);
    await execute('INSERT INTO cash_categories (name, flow, is_expense, can_be_due) VALUES (?, ?, ?, ?)', [c.name, c.flow, c.isExpense ? 1 : 0, c.canBeDue ? 1 : 0]);
    await logActivity(undefined, 'Settings', `Added petty cash category "${c.name}" (cash ${c.flow}${c.isExpense ? ', expense' : ''})`);
    return `Added "${c.name}"`;
  });
}

/** Renaming also renames it on existing Petty Cash Book entries. */
export async function updateCashCategory(categoryId: number, input: CashCategoryInput) {
  return runAction(async () => {
    const cid = id(categoryId, 'Category');
    const c = clean(input);
    await assertUnique(c.name, cid);
    return withTransaction(async (conn) => {
      const [old] = await query<{ name: string }>('SELECT name FROM cash_categories WHERE id = ? FOR UPDATE', [cid], conn);
      if (!old) throw new UserError('Category not found.');
      await execute('UPDATE cash_categories SET name = ?, flow = ?, is_expense = ?, can_be_due = ? WHERE id = ?', [c.name, c.flow, c.isExpense ? 1 : 0, c.canBeDue ? 1 : 0, cid], conn);
      if (old.name !== c.name) await execute('UPDATE expenses SET category = ? WHERE category = ?', [c.name, old.name], conn);
      await logActivity(conn, 'Settings', `Updated petty cash category "${old.name}"${old.name !== c.name ? ` → "${c.name}"` : ''}`);
      return `Saved "${c.name}"`;
    });
  });
}

/** Categories already used on entries can't be deleted (rename them instead). */
export async function deleteCashCategory(categoryId: number) {
  return runAction(async () => {
    const cid = id(categoryId, 'Category');
    const [c] = await query<{ name: string; used: number }>(
      'SELECT name, (SELECT COUNT(*) FROM expenses e WHERE e.category = cc.name) AS used FROM cash_categories cc WHERE id = ?',
      [cid],
    );
    if (!c) throw new UserError('Category not found.');
    if (Number(c.used) > 0) throw new UserError(`"${c.name}" is used on ${c.used} petty cash entr${Number(c.used) === 1 ? 'y' : 'ies'} — rename it instead of deleting.`);
    await execute('DELETE FROM cash_categories WHERE id = ?', [cid]);
    await logActivity(undefined, 'Settings', `Deleted petty cash category "${c.name}"`);
    return `Deleted "${c.name}"`;
  });
}
