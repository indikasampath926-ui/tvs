'use server';

import { execute, logActivity, nextDocNumber, pool, query, withTransaction } from '@/lib/db';
import { UserError, id, runAction, text } from '@/lib/action-utils';
import { cleanBike, cleanCustomer, type BikeInput, type CustomerInput } from '@/lib/registration';
import { CURRENT_USER } from '@/lib/config';

/** Service reminder chosen when the bike is registered (if any). */
async function addReminder(conn: Parameters<typeof execute>[2], bikeId: number, date: string | null) {
  if (!date) return;
  await execute('INSERT INTO service_reminders (bike_id, reminder_date) VALUES (?, ?)', [bikeId, date], conn);
}

export async function registerCustomer(customer: CustomerInput, bike: BikeInput) {
  return runAction(async () => {
    const c = cleanCustomer(customer);
    const b = cleanBike(bike);

    return withTransaction(async (conn) => {
      const code = await nextDocNumber(conn, 'customers', 'customer_code', 'CUST-', 4, 1001);
      const res = await execute(
        'INSERT INTO customers (customer_code, full_name, phone, nic_number, address) VALUES (?, ?, ?, ?, ?)',
        [code, c.name, c.phone, c.nic, c.address],
        conn,
      );
      const bikeRes = await execute(
        `INSERT INTO bikes (customer_id, plate_number, make_model, chassis_no, engine_no, model_year, current_mileage)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [res.insertId, b.plateNumber, b.makeModel, b.chassisNo, b.engineNo, b.year, b.mileage],
        conn,
      );
      await addReminder(conn, bikeRes.insertId, b.reminderDate);
      await logActivity(conn, 'Customers', `Registered new customer ${c.name} (${code}) with bike ${b.plateNumber}`, CURRENT_USER.name);
      return `Registered ${c.name} (${b.plateNumber})`;
    });
  });
}

export async function updateCustomer(customerId: number, customer: CustomerInput) {
  return runAction(async () => {
    const cid = id(customerId, 'Customer');
    const name = text(customer.name, 'Full name', { required: true, max: 120 });
    const res = await execute(
      'UPDATE customers SET full_name = ?, phone = ?, nic_number = ?, address = ? WHERE id = ?',
      [
        name,
        text(customer.phone, 'Mobile number', { required: true, max: 20 }),
        text(customer.nic, 'NIC', { max: 20 }) || null,
        text(customer.address, 'Address', { max: 255 }) || null,
        cid,
      ],
    );
    if (res.affectedRows === 0) throw new UserError('Customer not found.');
    await logActivity(pool, 'Customers', `Updated customer details for ${name}`, CURRENT_USER.name);
    return `Updated ${name}`;
  });
}

export async function addBike(customerId: number, bike: BikeInput) {
  return runAction(async () => {
    const cid = id(customerId, 'Customer');
    const b = cleanBike(bike);
    const [cust] = await query<{ name: string }>('SELECT full_name AS name FROM customers WHERE id = ?', [cid]);
    if (!cust) throw new UserError('Customer not found.');
    return withTransaction(async (conn) => {
      const bikeRes = await execute(
        `INSERT INTO bikes (customer_id, plate_number, make_model, chassis_no, engine_no, model_year, current_mileage)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [cid, b.plateNumber, b.makeModel, b.chassisNo, b.engineNo, b.year, b.mileage],
        conn,
      );
      await addReminder(conn, bikeRes.insertId, b.reminderDate);
      await logActivity(conn, 'Customers', `Added motorcycle ${b.plateNumber} (${b.makeModel}) to ${cust.name}`, CURRENT_USER.name);
      return `Added ${b.plateNumber} to ${cust.name}`;
    });
  });
}
