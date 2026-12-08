// Emergency/first-time Admin: creates an Admin user, or resets an existing user's password and makes them an active Admin.
// The sign-in page never offers this — normally an Admin adds users in Settings → System Users.
//
//   node scripts/create-admin.mjs --username=owner --password=Secret123 [--name="Owner Name"] [--env=.env.cloud] [--allow-weak]
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, scrypt as scryptCb } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const envFile = arg('env');
for (const file of envFile ? [envFile] : ['.env.local', '.env']) {
  const p = path.join(root, file);
  if (!fs.existsSync(p)) {
    if (envFile) throw new Error(`${file} not found`);
    continue;
  }
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  break;
}

const username = (arg('username') ?? '').toLowerCase();
const password = arg('password') ?? '';
const name = arg('name') ?? username;
if (!/^[a-z0-9._-]{3,50}$/.test(username)) throw new Error('--username: 3–50 characters (letters, numbers, dot, dash, underscore)');
// --allow-weak skips the length/letters+numbers rule for this one account (owner's explicit choice; not recommended).
if (!password) throw new Error('--password is required');
if (!process.argv.includes('--allow-weak') && (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)))
  throw new Error('--password: at least 8 characters with letters and numbers (or add --allow-weak)');

const scrypt = promisify(scryptCb);
const salt = randomBytes(16);
const hash = `scrypt$${salt.toString('hex')}$${(await scrypt(password, salt, 64)).toString('hex')}`;

const { DB_HOST = 'localhost', DB_PORT = '3306', DB_USER = 'root', DB_PASSWORD = '', DB_NAME = 'tvs', DB_SSL } = process.env;
const conn = await mysql.createConnection({
  host: DB_HOST,
  port: Number(DB_PORT),
  user: DB_USER,
  password: DB_PASSWORD,
  database: DB_NAME,
  ...(DB_SSL === 'true' ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } } : {}),
});
try {
  const [rows] = await conn.query('SELECT id FROM users WHERE username = ?', [username]);
  if (rows.length) {
    await conn.query(`UPDATE users SET role = 'Admin', is_active = 1, password_hash = ?, permissions = NULL WHERE id = ?`, [hash, rows[0].id]);
    console.log(`Updated @${username}: now an active Admin with the new password (${DB_NAME} on ${DB_HOST}).`);
  } else {
    await conn.query(`INSERT INTO users (full_name, username, role, password_hash) VALUES (?, ?, 'Admin', ?)`, [name, username, hash]);
    console.log(`Created Admin @${username} (${DB_NAME} on ${DB_HOST}).`);
  }
  await conn.query(`INSERT INTO activity_logs (module, action_description, performed_by) VALUES ('Settings', ?, 'System')`, [
    `Admin @${username} set up from the command line`,
  ]);
} finally {
  await conn.end();
}
