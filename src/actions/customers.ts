'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, nextDocNumber, pool, query, withTransaction } from '@/lib/db';
import { UserError, id, runAction, text } from '@/lib/action-utils';
import { cleanBike, cleanCustomer, type BikeInput, type CustomerInput } from '@/lib/registration';
import { holdForApproval } from '@/lib/approvals';

/** Bike type (Petrol / EV) of the chosen model in Settings → Bike Models. */
async function modelFuel(model: string) {
  const [m] = await query<{ fuelType: string | null }>('SELECT fuel_type AS fuelType FROM bike_models WHERE name = ?', [model]);
  return m?.fuelType ?? null;
}

/** Service reminder chosen when the bike is registered (if any). */
async function addReminder(conn: Parameters<typeof execute>[2], bikeId: number, date: string | null, note: string | null) {
  if (!date) return;
  await execute('INSERT INTO service_reminders (bike_id, reminder_date, note) VALUES (?, ?, ?)', [bikeId, date, note], conn);
}

export async function registerCustomer(customer: CustomerInput, bike: BikeInput) {
  return runAction(async () => {
    await requirePermission('customers', 'add');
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
        `INSERT INTO bikes (customer_id, plate_number, temp_number, make_model, chassis_no, engine_no, model_year, fuel_type, current_mileage)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [res.insertId, b.plateNumber, b.tempNumber, b.makeModel, b.chassisNo, b.engineNo, b.year, await modelFuel(b.makeModel), b.mileage],
        conn,
      );
      await addReminder(conn, bikeRes.insertId, b.reminderDate, b.serviceTypes);
      await logActivity(conn, 'Customers', `Registered new customer ${c.name} (${code}) with bike ${b.plateNumber}`);
      return `Registered ${c.name} (${b.plateNumber})`;
    });
  });
}

export async function updateCustomer(customerId: number, customer: CustomerInput) {
  return runAction(async () => {
    await requirePermission('customers', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('customers.updateCustomer', [customerId, customer]);
    if (held) return held;
    const cid = id(customerId, 'Customer');
    const name = text(customer.name, 'Full name', { required: true, max: 120 });
    const res = await execute('UPDATE customers SET full_name = ?, phone = ?, nic_number = ?, address = ? WHERE id = ?', [
      name,
      text(customer.phone, 'Mobile number', { required: true, max: 20 }),
      text(customer.nic, 'NIC', { max: 20 }) || null,
      text(customer.address, 'Address', { max: 255 }) || null,
      cid,
    ]);
    if (res.affectedRows === 0) throw new UserError('Customer not found.');
    await logActivity(pool, 'Customers', `Updated customer details for ${name}`);
    return `Updated ${name}`;
  });
}

export async function addBike(customerId: number, bike: BikeInput) {
  return runAction(async () => {
    await requirePermission('customers', 'add');
    const cid = id(customerId, 'Customer');
    const b = cleanBike(bike);
    const [cust] = await query<{ name: string }>('SELECT full_name AS name FROM customers WHERE id = ?', [cid]);
    if (!cust) throw new UserError('Customer not found.');
    return withTransaction(async (conn) => {
      const bikeRes = await execute(
        `INSERT INTO bikes (customer_id, plate_number, temp_number, make_model, chassis_no, engine_no, model_year, fuel_type, current_mileage)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [cid, b.plateNumber, b.tempNumber, b.makeModel, b.chassisNo, b.engineNo, b.year, await modelFuel(b.makeModel), b.mileage],
        conn,
      );
      await addReminder(conn, bikeRes.insertId, b.reminderDate, b.serviceTypes);
      await logActivity(conn, 'Customers', `Added motorcycle ${b.plateNumber} (${b.makeModel}) to ${cust.name}`);
      return `Added ${b.plateNumber} to ${cust.name}`;
    });
  });
}

/** Edit a registered motorcycle (plate, model, odometer, year, chassis, engine). */
export async function updateBike(bikeId: number, bike: BikeInput) {
  return runAction(async () => {
    await requirePermission('customers', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('customers.updateBike', [bikeId, bike]);
    if (held) return held;
    const bid = id(bikeId, 'Motorcycle');
    const b = cleanBike({ ...bike, reminderDate: '', serviceTypes: '' });
    const [taken] = await query('SELECT 1 FROM bikes WHERE plate_number = ? AND id <> ?', [b.plateNumber, bid]);
    if (taken) throw new UserError(`Motorcycle ${b.plateNumber} is already registered.`);
    const res = await execute(
      `UPDATE bikes SET plate_number = ?, temp_number = ?, make_model = ?, chassis_no = ?, engine_no = ?, model_year = ?, fuel_type = ?, current_mileage = ? WHERE id = ?`,
      [b.plateNumber, b.tempNumber, b.makeModel, b.chassisNo, b.engineNo, b.year, await modelFuel(b.makeModel), b.mileage, bid],
    );
    if (res.affectedRows === 0) throw new UserError('Motorcycle not found.');
    await logActivity(pool, 'Customers', `Updated motorcycle ${b.plateNumber} (${b.makeModel})`);
    return `Updated ${b.plateNumber}`;
  });
}

/** Delete a motorcycle — only if it has no job cards or invoices (its reminders go with it). */
export async function deleteBike(bikeId: number) {
  return runAction(async () => {
    await requirePermission('customers', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('customers.deleteBike', [bikeId]);
    if (held) return held;
    const bid = id(bikeId, 'Motorcycle');
    const [bike] = await query<{ plate: string; jobs: number; invoices: number; warranty: number }>(
      `SELECT plate_number AS plate,
              (SELECT COUNT(*) FROM job_cards WHERE bike_id = bikes.id) AS jobs,
              (SELECT COUNT(*) FROM invoices WHERE bike_id = bikes.id) AS invoices,
              (SELECT COUNT(*) FROM warranty_stock WHERE bike_id = bikes.id)
            + (SELECT COUNT(*) FROM warranty_claims WHERE bike_id = bikes.id) AS warranty
       FROM bikes WHERE id = ?`,
      [bid],
    );
    if (!bike) throw new UserError('Motorcycle not found.');
    if (Number(bike.warranty))
      throw new UserError(`${bike.plate} has ${Number(bike.warranty)} warranty claim(s) / replacement part(s) — delete those first.`);
    if (Number(bike.jobs) || Number(bike.invoices))
      throw new UserError(`${bike.plate} has ${Number(bike.jobs)} job card(s) and ${Number(bike.invoices)} invoice(s) — delete those first.`);
    return withTransaction(async (conn) => {
      await execute('UPDATE quotations SET bike_id = NULL WHERE bike_id = ?', [bid], conn);
      await execute('DELETE FROM bikes WHERE id = ?', [bid], conn);
      await logActivity(conn, 'Customers', `Deleted motorcycle ${bike.plate}`);
      return `Deleted ${bike.plate}`;
    });
  });
}

/** Delete a customer with their motorcycles — only if they have no job cards, invoices or quotations. */
export async function deleteCustomer(customerId: number) {
  return runAction(async () => {
    await requirePermission('customers', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('customers.deleteCustomer', [customerId]);
    if (held) return held;
    const cid = id(customerId, 'Customer');
    const [c] = await query<{ name: string; used: number }>(
      `SELECT full_name AS name,
              (SELECT COUNT(*) FROM job_cards WHERE customer_id = customers.id)
            + (SELECT COUNT(*) FROM invoices WHERE customer_id = customers.id)
            + (SELECT COUNT(*) FROM quotations WHERE customer_id = customers.id)
            + (SELECT COUNT(*) FROM warranty_stock w JOIN bikes b ON b.id = w.bike_id WHERE b.customer_id = customers.id) AS used
       FROM customers WHERE id = ?`,
      [cid],
    );
    if (!c) throw new UserError('Customer not found.');
    if (Number(c.used)) throw new UserError(`${c.name} has job cards, invoices, quotations or warranty stock items and can't be deleted.`);
    await execute('DELETE FROM customers WHERE id = ?', [cid]);
    await logActivity(pool, 'Customers', `Deleted customer ${c.name}`);
    return `Deleted ${c.name}`;
  });
}
