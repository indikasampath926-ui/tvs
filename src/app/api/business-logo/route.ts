import { query } from '@/lib/db';
import { getSessionUser } from '@/lib/session';

/** The business logo for invoice / quotation headers — any signed-in user. (No file extension, so the sign-in check always runs.) */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return new Response('Sign in first.', { status: 401 });
  let logo: { mime: string; data: Buffer } | undefined;
  try {
    [logo] = await query<{ mime: string; data: Buffer }>(
      'SELECT logo_mime AS mime, logo AS data FROM business_profile WHERE id = 1 AND logo IS NOT NULL AND logo_mime IS NOT NULL',
    );
  } catch {
    logo = undefined; // table not migrated yet
  }
  if (!logo) return new Response('No logo.', { status: 404 });
  return new Response(new Uint8Array(logo.data), {
    headers: {
      'Content-Type': logo.mime,
      // The URL carries ?v=<upload time>, so a new logo gets a new URL.
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}
