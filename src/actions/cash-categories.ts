'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, id, oneOf, runAction, text } from '@/lib/action-utils';
import { holdForApproval } from '@/lib/approvals';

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
    await requirePermission('settings', 'add');
    const c = clean(input);
    await assertUnique(c.name);
    await execute('INSERT INTO cash_categories (name, flow, is_expense, can_be_due) VALUES (?, ?, ?, ?)', [
      c.name,
      c.flow,
      c.isExpense ? 1 : 0,
      c.canBeDue ? 1 : 0,
    ]);
    await logActivity(undefined, 'Settings', `Added cash ledger category "${c.name}" (cash ${c.flow}${c.isExpense ? ', expense' : ''})`);
    return `Added "${c.name}"`;
  });
}

/** Renaming also renames it on existing Cash Ledger entries. */
export async function updateCashCategory(categoryId: number, input: CashCategoryInput) {
  return runAction(async () => {
    await requirePermission('settings', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('cash-categories.updateCashCategory', [categoryId, input]);
    if (held) return held;
    const cid = id(categoryId, 'Category');
    const c = clean(input);
    await assertUnique(c.name, cid);
    return withTransaction(async (conn) => {
      const [old] = await query<{ name: string }>('SELECT name FROM cash_categories WHERE id = ? FOR UPDATE', [cid], conn);
      if (!old) throw new UserError('Category not found.');
      await execute(
        'UPDATE cash_categories SET name = ?, flow = ?, is_expense = ?, can_be_due = ? WHERE id = ?',
        [c.name, c.flow, c.isExpense ? 1 : 0, c.canBeDue ? 1 : 0, cid],
        conn,
      );
      if (old.name !== c.name) await execute('UPDATE expenses SET category = ? WHERE category = ?', [c.name, old.name], conn);
      await logActivity(conn, 'Settings', `Updated cash ledger category "${old.name}"${old.name !== c.name ? ` → "${c.name}"` : ''}`);
      return `Saved "${c.name}"`;
    });
  });
}

/** Categories already used on entries can't be deleted (rename them instead). */
export async function deleteCashCategory(categoryId: number) {
  return runAction(async () => {
    await requirePermission('settings', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('cash-categories.deleteCashCategory', [categoryId]);
    if (held) return held;
    const cid = id(categoryId, 'Category');
    const [c] = await query<{ name: string; used: number }>(
      'SELECT name, (SELECT COUNT(*) FROM expenses e WHERE e.category = cc.name) AS used FROM cash_categories cc WHERE id = ?',
      [cid],
    );
    if (!c) throw new UserError('Category not found.');
    if (Number(c.used) > 0)
      throw new UserError(`"${c.name}" is used on ${c.used} cash ledger entr${Number(c.used) === 1 ? 'y' : 'ies'} — rename it instead of deleting.`);
    await execute('DELETE FROM cash_categories WHERE id = ?', [cid]);
    await logActivity(undefined, 'Settings', `Deleted cash ledger category "${c.name}"`);
    return `Deleted "${c.name}"`;
  });
}

// ---------------------------------------------------------------- sub categories

async function assertUniqueSub(categoryId: number, name: string, exceptId = 0) {
  const [dup] = await query('SELECT 1 FROM cash_subcategories WHERE category_id = ? AND name = ? AND id <> ?', [categoryId, name, exceptId]);
  if (dup) throw new UserError(`"${name}" is already under this category.`);
}

export async function addCashSubcategory(categoryId: number, name: string) {
  return runAction(async () => {
    await requirePermission('settings', 'add');
    const cid = id(categoryId, 'Category');
    const sub = text(name, 'Sub category name', { required: true, max: 60 });
    const [c] = await query<{ name: string }>('SELECT name FROM cash_categories WHERE id = ?', [cid]);
    if (!c) throw new UserError('Category not found.');
    await assertUniqueSub(cid, sub);
    await execute('INSERT INTO cash_subcategories (category_id, name) VALUES (?, ?)', [cid, sub]);
    await logActivity(undefined, 'Settings', `Added sub category "${sub}" under "${c.name}"`);
    return `Added "${sub}"`;
  });
}

/** Renaming also renames it on existing Cash Ledger entries. */
export async function updateCashSubcategory(subId: number, name: string) {
  return runAction(async () => {
    await requirePermission('settings', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('cash-categories.updateCashSubcategory', [subId, name]);
    if (held) return held;
    const sid = id(subId, 'Sub category');
    const sub = text(name, 'Sub category name', { required: true, max: 60 });
    return withTransaction(async (conn) => {
      const [old] = await query<{ name: string; categoryId: number; category: string }>(
        'SELECT s.name, s.category_id AS categoryId, c.name AS category FROM cash_subcategories s JOIN cash_categories c ON c.id = s.category_id WHERE s.id = ? FOR UPDATE',
        [sid],
        conn,
      );
      if (!old) throw new UserError('Sub category not found.');
      const [dup] = await query('SELECT 1 FROM cash_subcategories WHERE category_id = ? AND name = ? AND id <> ?', [old.categoryId, sub, sid], conn);
      if (dup) throw new UserError(`"${sub}" is already under this category.`);
      await execute('UPDATE cash_subcategories SET name = ? WHERE id = ?', [sub, sid], conn);
      if (old.name !== sub) await execute('UPDATE expenses SET subcategory = ? WHERE category = ? AND subcategory = ?', [sub, old.category, old.name], conn);
      await logActivity(conn, 'Settings', `Updated sub category "${old.category} › ${old.name}"${old.name !== sub ? ` → "${sub}"` : ''}`);
      return `Saved "${sub}"`;
    });
  });
}

/** Sub categories already used on entries can't be deleted (rename them instead). */
export async function deleteCashSubcategory(subId: number) {
  return runAction(async () => {
    await requirePermission('settings', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('cash-categories.deleteCashSubcategory', [subId]);
    if (held) return held;
    const sid = id(subId, 'Sub category');
    const [s] = await query<{ name: string; category: string; used: number }>(
      `SELECT s.name, c.name AS category,
              (SELECT COUNT(*) FROM expenses e WHERE e.category = c.name AND e.subcategory = s.name) AS used
       FROM cash_subcategories s JOIN cash_categories c ON c.id = s.category_id WHERE s.id = ?`,
      [sid],
    );
    if (!s) throw new UserError('Sub category not found.');
    if (Number(s.used) > 0)
      throw new UserError(`"${s.name}" is used on ${s.used} cash ledger entr${Number(s.used) === 1 ? 'y' : 'ies'} — rename it instead of deleting.`);
    await execute('DELETE FROM cash_subcategories WHERE id = ?', [sid]);
    await logActivity(undefined, 'Settings', `Deleted sub category "${s.category} › ${s.name}"`);
    return `Deleted "${s.name}"`;
  });
}
