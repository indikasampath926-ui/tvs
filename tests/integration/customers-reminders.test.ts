import { beforeEach, describe, expect, it } from 'vitest';
import { addBike, deleteBike, deleteCustomer, registerCustomer, updateBike, updateCustomer } from '@/actions/customers';
import { createJobCard } from '@/actions/jobs';
import { addServiceReminder, deleteReminder, markReminderDone, updateReminderDetails } from '@/actions/reminders';
import { query } from '@/lib/db';
import { fails, ok, one, resetDb, signInAs, today, type TestUsers } from './helpers';
import { isoDate } from '@/lib/format';

let u: TestUsers;
beforeEach(async () => {
  u = await resetDb();
  signInAs(u.manager);
});

const register = (plate = 'wpbaa4821', extra: Record<string, string> = {}) =>
  registerCustomer({ name: 'Kasun Perera', phone: '077 123 4567' }, { plateNumber: plate, makeModel: 'TVS Apache RTR 160', mileage: '15400', ...extra });
const bikeId = async (plate = 'WP BAA-4821') => (await one<{ id: number }>('SELECT id FROM bikes WHERE plate_number = ?', [plate])).id;
const customerId = async () => (await one<{ id: number }>('SELECT id FROM customers LIMIT 1')).id;

describe('bike registration', () => {
  it('registers customer + bike with a formatted plate and a customer code', async () => {
    ok(await register());
    const c = await one<{ code: string; name: string }>('SELECT customer_code AS code, full_name AS name FROM customers');
    expect(c).toEqual({ code: 'CUST-1001', name: 'Kasun Perera' });
    const b = await one<{ plate: string; km: number }>('SELECT plate_number AS plate, current_mileage AS km FROM bikes');
    expect(b).toEqual({ plate: 'WP BAA-4821', km: 15400 });
  });

  it('creates the service reminder with the chosen service types', async () => {
    ok(await register('wpbaa4821', { reminderDate: isoDate(30), serviceTypes: 'Full Service, Oil Change' }));
    const r = await one<{ note: string; status: string }>('SELECT note, status FROM service_reminders');
    expect(r).toEqual({ note: 'Full Service, Oil Change', status: 'Pending' });
  });

  it('registers a bike with only an Unregistered No., then keeps that number when the plate arrives', async () => {
    ok(await register('', { tempNumber: 'md2a11cz5lca12345' }));
    const id = await bikeId('UNREG MD2A11CZ5LCA12345');
    expect((await one<{ t: string }>('SELECT temp_number AS t FROM bikes WHERE id = ?', [id])).t).toBe('MD2A11CZ5LCA12345');
    fails(await register('', { tempNumber: 'MD2A11CZ5LCA12345' }), /already/);
    fails(await register(''), /Unregistered No/);
    ok(await updateBike(id, { plateNumber: 'wpbaa4821', tempNumber: 'MD2A11CZ5LCA12345', makeModel: 'TVS Apache RTR 160', mileage: '15400' }));
    expect(await one('SELECT plate_number AS plate, temp_number AS t FROM bikes WHERE id = ?', [id])).toEqual({ plate: 'WP BAA-4821', t: 'MD2A11CZ5LCA12345' });
  });

  it('refuses a duplicate plate', async () => {
    ok(await register());
    fails(await register('WP BAA 4821'), /already exists/);
  });

  it('adds a second bike, edits it, and refuses to take an existing plate', async () => {
    ok(await register());
    const cid = await customerId();
    ok(await addBike(cid, { plateNumber: 'cab1234', makeModel: 'Honda Dio', mileage: 800 }));
    const second = await bikeId('CAB-1234');
    ok(await updateBike(second, { plateNumber: 'cab1235', makeModel: 'Honda Dio', mileage: 900, year: '2022' }));
    const b = await one<{ plate: string; km: number; year: string }>(
      'SELECT plate_number AS plate, current_mileage AS km, model_year AS year FROM bikes WHERE id = ?',
      [second],
    );
    expect(b).toEqual({ plate: 'CAB-1235', km: 900, year: '2022' });
    fails(await updateBike(second, { plateNumber: 'WP BAA-4821', makeModel: 'Honda Dio', mileage: 900 }), /already registered/);
  });

  it('edits customer details', async () => {
    ok(await register());
    ok(await updateCustomer(await customerId(), { name: 'Kasun P.', phone: '0711111111', address: 'Kuruwita' }));
    expect(await one('SELECT full_name AS name, phone, address FROM customers')).toEqual({ name: 'Kasun P.', phone: '0711111111', address: 'Kuruwita' });
  });
});

describe('deleting bikes and customers', () => {
  it('deletes an unused bike together with its reminders', async () => {
    ok(await register('wpbaa4821', { reminderDate: isoDate(10) }));
    ok(await deleteBike(await bikeId()));
    expect(await query('SELECT id FROM bikes')).toHaveLength(0);
    expect(await query('SELECT id FROM service_reminders')).toHaveLength(0);
  });

  it('refuses to delete a bike or customer that has job cards', async () => {
    ok(await register());
    const bid = await bikeId();
    const cid = await customerId();
    ok(await createJobCard({ customerId: cid, bikeId: bid, odometerIn: 15500 }));
    fails(await deleteBike(bid), /1 job card/);
    fails(await deleteCustomer(cid), /can't be deleted/);
  });

  it('deletes a customer and all their bikes when unused', async () => {
    ok(await register());
    ok(await deleteCustomer(await customerId()));
    expect(await query('SELECT id FROM customers')).toHaveLength(0);
    expect(await query('SELECT id FROM bikes')).toHaveLength(0);
  });

  it('needs the Delete privilege (Cashier default has none)', async () => {
    ok(await register());
    signInAs(u.cashier);
    fails(await deleteBike(await bikeId()), /"Delete" privilege/);
  });
});

describe('service reminders', () => {
  it('adds, details, completes and deletes a reminder', async () => {
    ok(await register());
    const bid = await bikeId();
    ok(await addServiceReminder(bid, isoDate(7), 'Full Service'));
    const r = await one<{ id: number }>('SELECT id FROM service_reminders');
    ok(await updateReminderDetails(r.id, 'Called — coming Friday'));
    expect((await one<{ details: string }>('SELECT details FROM service_reminders')).details).toBe('Called — coming Friday');
    ok(await updateReminderDetails(r.id, ''));
    expect((await one<{ details: string | null }>('SELECT details FROM service_reminders')).details).toBeNull();
    ok(await markReminderDone(r.id));
    expect((await one<{ status: string }>('SELECT status FROM service_reminders')).status).toBe('Done');
    ok(await deleteReminder(r.id));
    expect(await query('SELECT id FROM service_reminders')).toHaveLength(0);
  });

  it('opening a job card completes the bike’s pending reminder', async () => {
    ok(await register('wpbaa4821', { reminderDate: today() }));
    ok(await createJobCard({ customerId: await customerId(), bikeId: await bikeId(), odometerIn: 16000 }));
    expect((await one<{ status: string }>('SELECT status FROM service_reminders')).status).toBe('Done');
  });
});
