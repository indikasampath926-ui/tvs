// Creates the database (if needed), recreates all tables and loads demo data.
//   npm run db:reset    -> schema + demo data
//   npm run db:schema   -> schema only (empty tables)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// --env=.env.cloud loads another settings file (e.g. the cloud database) instead of .env.local
const envArg = process.argv.find((a) => a.startsWith('--env='))?.slice(6);
for (const file of envArg ? [envArg] : ['.env.local', '.env']) {
  const p = path.join(root, file);
  if (fs.existsSync(p)) {
    process.loadEnvFile(p);
    console.log(`Using settings from ${file}`);
    break;
  } else if (envArg) {
    console.error(`Settings file not found: ${file}`);
    process.exit(1);
  }
}

const {
  DB_HOST = 'localhost',
  DB_PORT = '3306',
  DB_USER = 'root',
  DB_PASSWORD = '',
  DB_NAME = 'tvs',
} = process.env;

if (!/^[A-Za-z0-9_]+$/.test(DB_NAME)) {
  console.error(`Invalid DB_NAME "${DB_NAME}" (letters, digits and _ only).`);
  process.exit(1);
}

const withSeed = !process.argv.includes('--no-seed');

const conn = await mysql.createConnection({
  host: DB_HOST,
  port: Number(DB_PORT),
  user: DB_USER,
  password: DB_PASSWORD,
  ...(process.env.DB_SSL === 'true' ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } } : {}),
  multipleStatements: true,
});

try {
  await conn.query(
    `CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  );
  await conn.query(`USE \`${DB_NAME}\``);
  await conn.query(fs.readFileSync(path.join(root, 'database/schema.sql'), 'utf8'));
  console.log(`✔ Schema created in database "${DB_NAME}"`);
  if (withSeed) {
    await conn.query(fs.readFileSync(path.join(root, 'database/seed.sql'), 'utf8'));
    console.log('✔ Demo data loaded');
  }
} catch (err) {
  console.error('✖ Database setup failed:', err.message);
  process.exitCode = 1;
} finally {
  await conn.end();
}
