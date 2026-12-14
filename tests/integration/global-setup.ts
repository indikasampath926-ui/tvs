// Runs once before the integration tests: (re)creates the empty test database from database/schema.sql.
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { TEST_DB, useTestDatabase } from './env';

export default async function setup() {
  useTestDatabase();
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    multipleStatements: true,
  });
  try {
    await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
    await conn.query(`CREATE DATABASE \`${TEST_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conn.query(`USE \`${TEST_DB}\``);
    await conn.query(fs.readFileSync(path.resolve(import.meta.dirname, '../../database/schema.sql'), 'utf8'));
    // The tests rely on the newest columns; fail early if schema.sql is behind the migrations.
    for (const [table, column] of [
      ['users', 'permissions'],
      ['purchase_invoices', 'paid_amount'],
      ['purchase_payments', 'method'],
      ['purchase_payments', 'cheque_status'],
      ['bikes', 'temp_number'],
      ['staff', 'employee_no'],
      ['employee_numbers', 'employee_no'],
      ['service_reminders', 'invoice_id'],
      ['bank_transactions', 'expense_id'],
      ['bank_transactions', 'category'],
      ['bank_transactions', 'invoice_payment_id'],
      ['invoice_payments', 'bank_id'],
      ['payroll_records', 'pay_method'],
      ['bank_transactions', 'payroll_record_id'],
      ['allowance_types', 'default_rate'],
      ['payroll_allowances', 'amount'],
      ['staff_allowances', 'rate'],
      ['allowance_payments', 'bank_txn_id'],
      ['bank_withdrawal_categories', 'kind'],
      ['job_cards', 'service_types'],
      ['service_reminders', 'details'],
    ]) {
      const [rows] = await conn.query('SELECT 1 FROM information_schema.columns WHERE table_schema = ? AND table_name = ? AND column_name = ?', [
        TEST_DB,
        table,
        column,
      ]);
      if (!(rows as unknown[]).length) throw new Error(`database/schema.sql is missing ${table}.${column}`);
    }
  } finally {
    await conn.end();
  }
}
