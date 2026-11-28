'use server';

import { execute, logActivity, nextDocNumber, pool, query, withTransaction } from '@/lib/db';
import { UserError, id, num, runAction, text } from '@/lib/action-utils';
import { CURRENT_USER } from '@/lib/config';

export interface BikeInput {
  plateNumber: string;
  makeModel: string;
  mileage: number | string;
  chassisNo?: string;
  engineNo?: string;
  year?: string;
}

export interface CustomerInput {
  name: string;
  phone: string;
  nic?: string;
  address?: string;
}

function cleanBike(b: BikeInput) {
  return {
    plateNumber: text(b.plateNumber, 'Registration plate', { required: true, max: 25 }).toUpperCase(),
    makeModel: text(b.makeModel, 'Make & model', { required: true, max: 100 }),
    mileage: num(b.mileage || 0, 'Odometer', { min: 0, int: true }),
    chassisNo: text(b.chassisNo, 'Chassis number', { max: 50 }).toUpperCase() || null,
    engineNo: text(b.engineNo, 'Engine number', { max: 50 }).toUpperCase() || null,
    year: text(b.year, 'Year', { max: 4 }) || null,
  };
}

export async function registerCustomer(customer: CustomerInput, bike: BikeInput) {
  return runAction(async () => {
    const c = {
      name: text(customer.name, 'Full name', { required: true, max: 120 }),
      phone: text(customer.phone, 'Mobile number', { required: true, max: 20 }),
      nic: text(customer.nic, 'NIC', { max: 20 }) || null,
      address: text(customer.address, 'Address', { max: 255 }) || null,
    };
    const b = cleanBike(bike);

    return withTransaction(async (conn) => {
      const code = await nextDocNumber(conn, 'customers', 'customer_code', 'CUST-', 4, 1001);
      const res = await execute(
        'INSERT INTO customers (customer_code, full_name, phone, nic_number, address) VALUES (?, ?, ?, ?, ?)',
        [code, c.name, c.phone, c.nic, c.address],
        conn,
      );
      await execute(
        `INSERT INTO bikes (customer_id, plate_number, make_model, chassis_no, engine_no, model_year, current_mileage)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [res.insertId, b.plateNumber, b.makeModel, b.chassisNo, b.engineNo, b.year, b.mileage],
        conn,
      );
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
      await execute(
        `INSERT INTO bikes (customer_id, plate_number, make_model, chassis_no, engine_no, model_year, current_mileage)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [cid, b.plateNumber, b.makeModel, b.chassisNo, b.engineNo, b.year, b.mileage],
        conn,
      );
      await logActivity(conn, 'Customers', `Added motorcycle ${b.plateNumber} (${b.makeModel}) to ${cust.name}`, CURRENT_USER.name);
      return `Added ${b.plateNumber} to ${cust.name}`;
    });
  });
}
