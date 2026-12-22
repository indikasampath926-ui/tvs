'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query } from '@/lib/db';
import { UserError, id, runAction, text } from '@/lib/action-utils';
import { holdForApproval } from '@/lib/approvals';

async function findName(categoryId: number) {
  const [row] = await query<{ name: string }>('SELECT name FROM service_categories WHERE id = ?', [categoryId]);
  if (!row) throw new UserError('Service type not found.');
  return row.name;
}

async function assertUnique(name: string, exceptId = 0) {
  const [dup] = await query('SELECT 1 FROM service_categories WHERE name = ? AND id <> ?', [name, exceptId]);
  if (dup) throw new UserError(`"${name}" is already in the list.`);
}

export async function addServiceCategory(name: string) {
  return runAction(async () => {
    await requirePermission('settings', 'add');
    const clean = text(name, 'Service type name', { required: true, max: 100 });
    await assertUnique(clean);
    await execute('INSERT INTO service_categories (name) VALUES (?)', [clean]);
    await logActivity(undefined, 'Settings', `Added service type "${clean}"`);
    return `Added "${clean}"`;
  });
}

export async function renameServiceCategory(categoryId: number, name: string) {
  return runAction(async () => {
    await requirePermission('settings', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('service-categories.renameServiceCategory', [categoryId, name]);
    if (held) return held;
    const cid = id(categoryId, 'Service type');
    const old = await findName(cid);
    const clean = text(name, 'Service type name', { required: true, max: 100 });
    await assertUnique(clean, cid);
    await execute('UPDATE service_categories SET name = ? WHERE id = ?', [clean, cid]);
    await logActivity(undefined, 'Settings', `Renamed service type "${old}" to "${clean}"`);
    return `Renamed to "${clean}"`;
  });
}

/** Job cards keep their description text, so deleting a category never changes past job cards. */
export async function deleteServiceCategory(categoryId: number) {
  return runAction(async () => {
    await requirePermission('settings', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('service-categories.deleteServiceCategory', [categoryId]);
    if (held) return held;
    const cid = id(categoryId, 'Service type');
    const name = await findName(cid);
    await execute('DELETE FROM service_categories WHERE id = ?', [cid]);
    await logActivity(undefined, 'Settings', `Deleted service type "${name}"`);
    return `Deleted "${name}"`;
  });
}
