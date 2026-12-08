// Signed login cookie (used by the proxy and the server). No database access here.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'motocare_session';
/** Signed-in users stay signed in for 7 days. */
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

/** SESSION_SECRET if set; otherwise derived from the (secret) database settings so no extra setup is needed. */
function secret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  return createHash('sha256')
    .update(`motocare-session:${process.env.DB_PASSWORD ?? ''}:${process.env.DB_HOST ?? ''}:${process.env.DB_NAME ?? ''}`)
    .digest('hex');
}

const sign = (data: string) => createHmac('sha256', secret()).update(data).digest('base64url');

export function createSessionToken(userId: number): string {
  const data = Buffer.from(JSON.stringify({ u: userId, e: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE })).toString('base64url');
  return `${data}.${sign(data)}`;
}

/** The user id in a valid, unexpired token — or null. */
export function readSessionToken(token: string | undefined | null): number | null {
  if (!token) return null;
  const [data, sig] = token.split('.');
  if (!data || !sig) return null;
  const expected = Buffer.from(sign(data));
  const actual = Buffer.from(sig);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const { u, e } = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as { u: number; e: number };
    if (!Number.isInteger(u) || u <= 0 || typeof e !== 'number' || e < Date.now() / 1000) return null;
    return u;
  } catch {
    return null;
  }
}
