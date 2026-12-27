import mysql from 'mysql2/promise';

const config = {
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 3306),
  user: process.env.DB_USER ?? 'root',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'tvs',
  // Cloud databases (TiDB Cloud, Aiven…) require TLS: set DB_SSL=true.
  ...(process.env.DB_SSL === 'true' ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } } : {}),
};
// MySQL session time zone, so CURRENT_TIMESTAMP is Sri Lanka time even on a UTC cloud server.
const DB_TIMEZONE = process.env.DB_TIMEZONE ?? '+05:30';
const configKey = JSON.stringify(config);

// Reuse one pool across hot reloads in development, but rebuild it when .env.local changes.
const globalForDb = globalThis as unknown as { mysqlPool?: mysql.Pool; mysqlPoolKey?: string };

if (globalForDb.mysqlPool && globalForDb.mysqlPoolKey !== configKey) {
  globalForDb.mysqlPool.end().catch(() => {});
  globalForDb.mysqlPool = undefined;
}

export const pool =
  globalForDb.mysqlPool ??
  mysql.createPool({
    ...config,
    waitForConnections: true,
    connectionLimit: process.env.VERCEL || process.env.NETLIFY ? 3 : 10, // serverless: keep each instance's pool small
    decimalNumbers: true, // DECIMAL -> number
    dateStrings: true, // DATE/DATETIME -> 'YYYY-MM-DD[ HH:MM:SS]'
  });

if (!globalForDb.mysqlPool) {
  pool.pool.on('connection', (conn) => {
    conn.query(`SET time_zone = '${DB_TIMEZONE.replace(/[^0-9:+-]/g, '')}'`);
  });
}

if (process.env.NODE_ENV !== 'production') {
  globalForDb.mysqlPool = pool;
  globalForDb.mysqlPoolKey = configKey;
}

export type Db = mysql.Pool | mysql.PoolConnection;

/** Run a SELECT and get typed rows. */
export async function query<T>(sql: string, params: unknown[] = [], db: Db = pool): Promise<T[]> {
  const [rows] = await db.query(sql, params);
  return rows as T[];
}

/** Run an INSERT/UPDATE/DELETE. */
export async function execute(sql: string, params: unknown[] = [], db: Db = pool) {
  const [result] = await db.query<mysql.ResultSetHeader>(sql, params);
  return result;
}

/** Run several statements atomically. */
export async function withTransaction<T>(fn: (conn: mysql.PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Next sequential document number, e.g. JOB-2026-087.
 * Call inside a transaction; the UNIQUE index guards against races.
 */
export async function nextDocNumber(
  conn: Db,
  table: 'customers' | 'job_cards' | 'quotations' | 'invoices' | 'warranty_stock' | 'warranty_claims',
  column: 'customer_code' | 'job_number' | 'quote_number' | 'invoice_number' | 'ref_number' | 'claim_number',
  prefix: string,
  pad = 3,
  start = 1,
): Promise<string> {
  const rows = await query<{ code: string }>(
    `SELECT ${column} AS code FROM ${table} WHERE ${column} LIKE ?
     ORDER BY LENGTH(${column}) DESC, ${column} DESC LIMIT 1 FOR UPDATE`,
    [prefix + '%'],
    conn,
  );
  const last = rows[0] ? parseInt(rows[0].code.slice(prefix.length), 10) : NaN;
  const next = Number.isFinite(last) ? last + 1 : start;
  return prefix + String(next).padStart(pad, '0');
}

/** Writes an audit-trail entry. Pass the transaction connection when inside one. */
export async function logActivity(db: Db | undefined, module: string, action: string, user?: string) {
  // Recorded against the signed-in user unless a name is given; a change applied by an Admin's approval names both.
  const run = await import('./approval-context').then((m) => m.approvalRun.getStore()).catch(() => undefined);
  const by = run
    ? `${run.requestedBy} (approved by ${run.approvedBy})`.slice(0, 100)
    : (user ?? (await import('./session').then((m) => m.getSessionUser()).catch(() => null))?.name ?? 'System');
  await execute('INSERT INTO activity_logs (module, action_description, performed_by) VALUES (?, ?, ?)', [module, action, by], db ?? pool);
}
