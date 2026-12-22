import { beforeEach, describe, expect, it } from 'vitest';
import { approveChangeRequest, cancelChangeRequest, rejectChangeRequest, setApprovalModule } from '@/actions/approvals';
import { deleteCustomer } from '@/actions/customers';
import { updatePart } from '@/actions/inventory';
import { query } from '@/lib/db';
import { getChangeRequests } from '@/lib/data';
import { addPartFixture, fails, ok, resetDb, signInAs, type TestUsers } from './helpers';

let u: TestUsers;
let partId: number;
const part = async () =>
  (await query<{ name: string; price: string }>('SELECT part_name AS name, selling_price AS price FROM inventory_parts WHERE id = ?', [partId]))[0];
const edit = (sellingPrice: number) =>
  updatePart(partId, { sku: 'OIL-1', name: 'Engine Oil 1L', category: 'Oils', costPrice: 1800, sellingPrice, stock: 10, minStock: 2 });

beforeEach(async () => {
  u = await resetDb();
  signInAs(u.admin);
  partId = await addPartFixture('Engine Oil 1L', 2500, 10, 1800);
  ok(await setApprovalModule('inventory', true));
});

describe('approval workflow for Staff edits', () => {
  it('a Manager edit is held, changes nothing, and is saved once an Admin approves', async () => {
    signInAs(u.manager);
    expect(ok(await edit(2750))).toMatch(/Sent to an Admin for approval \(request #\d+\): Edit spare part — Engine Oil 1L/);
    expect(Number((await part()).price)).toBe(2500);
    expect(ok(await edit(2750))).toMatch(/already waiting/); // the same change is not queued twice
    const [req] = await getChangeRequests({ id: u.manager, role: 'Manager' });
    expect(req).toMatchObject({ status: 'Pending', actionKey: 'inventory.updatePart', requestedBy: 'Test Manager' });
    fails(await approveChangeRequest(req.id), /Only an Admin/);

    signInAs(u.admin);
    ok(await approveChangeRequest(req.id));
    expect(Number((await part()).price)).toBe(2750);
    expect((await getChangeRequests({ id: u.admin, role: 'Admin' }))[0]).toMatchObject({ status: 'Approved', reviewedBy: 'Test Admin' });
    const [log] = await query<{ by: string }>("SELECT performed_by AS `by` FROM activity_logs WHERE module = 'Inventory' ORDER BY id DESC LIMIT 1");
    expect(log.by).toBe('Test Manager (approved by Test Admin)');
    fails(await approveChangeRequest(req.id), /already approved/);
  });

  it('Admin edits apply at once; rejecting or cancelling saves nothing', async () => {
    ok(await edit(2600));
    expect(Number((await part()).price)).toBe(2600);

    signInAs(u.manager);
    ok(await edit(9999));
    ok(await edit(1));
    const [a, b] = await getChangeRequests({ id: u.manager, role: 'Manager' });
    ok(await cancelChangeRequest(b.id));
    signInAs(u.admin);
    ok(await rejectChangeRequest(a.id, 'Too high'));
    expect(Number((await part()).price)).toBe(2600);
    const all = await getChangeRequests({ id: u.admin, role: 'Admin' });
    expect(all.map((r) => r.status).sort()).toEqual(['Cancelled', 'Rejected']);
  });

  it('sections without approval apply Staff edits immediately; a failing approval stays pending with the reason', async () => {
    ok(await setApprovalModule('inventory', false));
    signInAs(u.manager);
    ok(await edit(3000));
    expect(Number((await part()).price)).toBe(3000);

    signInAs(u.admin);
    ok(await setApprovalModule('customers', true));
    signInAs(u.manager);
    ok(await deleteCustomer(999999)); // held — checked only when approved
    signInAs(u.admin);
    const [req] = await getChangeRequests({ id: u.admin, role: 'Admin' });
    fails(await approveChangeRequest(req.id), /Could not apply/);
    expect((await getChangeRequests({ id: u.admin, role: 'Admin' }))[0]).toMatchObject({ status: 'Pending' });
    expect((await getChangeRequests({ id: u.admin, role: 'Admin' }))[0].lastError).toBeTruthy();
  });
});
