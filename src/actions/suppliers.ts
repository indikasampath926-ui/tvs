'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query } from '@/lib/db';
import { UserError, id, runAction, text } from '@/lib/action-utils';
import { holdForApproval } from '@/lib/approvals';

export interface SupplierInput {
  name: string;
  phone?: string;
  address?: string;
}

function clean(input: SupplierInput) {
  return {
    name: text(input.name, 'Supplier name', { required: true, max: 120 }),
    phone: text(input.phone, 'Phone', { max: 20 }) || null,
    address: text(input.address, 'Address', { max: 255 }) || null,
  };
}

async function assertUnique(name: string, exceptId = 0) {
  const [dup] = await query('SELECT 1 FROM suppliers WHERE name = ? AND id <> ?', [name, exceptId]);
  if (dup) throw new UserError(`"${name}" is already in the list.`);
}

export async function addSupplier(input: SupplierInput) {
  return runAction(async () => {
    await requirePermission('settings', 'add');
    const s = clean(input);
    await assertUnique(s.name);
    await execute('INSERT INTO suppliers (name, phone, address) VALUES (?, ?, ?)', [s.name, s.phone, s.address]);
    await logActivity(undefined, 'Settings', `Added supplier "${s.name}"`);
    return `Added ${s.name}`;
  });
}

export async function updateSupplier(supplierId: number, input: SupplierInput) {
  return runAction(async () => {
    await requirePermission('settings', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('suppliers.updateSupplier', [supplierId, input]);
    if (held) return held;
    const sid = id(supplierId, 'Supplier');
    const s = clean(input);
    await assertUnique(s.name, sid);
    const res = await execute('UPDATE suppliers SET name = ?, phone = ?, address = ? WHERE id = ?', [s.name, s.phone, s.address, sid]);
    if (res.affectedRows === 0) throw new UserError('Supplier not found.');
    await logActivity(undefined, 'Settings', `Updated supplier "${s.name}"`);
    return `Saved ${s.name}`;
  });
}

/** Suppliers with invoices can't be deleted (their bills must keep their supplier). */
export async function deleteSupplier(supplierId: number) {
  return runAction(async () => {
    await requirePermission('settings', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('suppliers.deleteSupplier', [supplierId]);
    if (held) return held;
    const sid = id(supplierId, 'Supplier');
    const [s] = await query<{ name: string; bills: number }>(
      'SELECT s.name, (SELECT COUNT(*) FROM purchase_invoices WHERE supplier_id = s.id) AS bills FROM suppliers s WHERE s.id = ?',
      [sid],
    );
    if (!s) throw new UserError('Supplier not found.');
    if (Number(s.bills) > 0) throw new UserError(`${s.name} has ${s.bills} supplier invoice(s), so it can't be deleted.`);
    await execute('DELETE FROM suppliers WHERE id = ?', [sid]);
    await logActivity(undefined, 'Settings', `Deleted supplier "${s.name}"`);
    return `Deleted ${s.name}`;
  });
}
