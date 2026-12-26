import type { NextRequest } from 'next/server';
import { query } from '@/lib/db';
import { getSessionUser } from '@/lib/session';
import { hasPerm } from '@/lib/permissions';

/** A price list update's reference image — for signed-in users who may view Spare Parts. (No file extension in the URL, so the sign-in check always runs.) */
export async function GET(_req: NextRequest, ctx: RouteContext<'/api/price-list-images/[id]'>) {
  const user = await getSessionUser();
  if (!user) return new Response('Sign in first.', { status: 401 });
  if (!hasPerm(user.permissions, 'inventory', 'view')) return new Response('No access.', { status: 403 });
  const { id } = await ctx.params;
  const imageId = Number(id);
  if (!Number.isInteger(imageId) || imageId < 1) return new Response('Not found.', { status: 404 });
  const [img] = await query<{ mime: string; data: Buffer; fileName: string }>(
    'SELECT mime, data, file_name AS fileName FROM price_list_images WHERE id = ?',
    [imageId],
  );
  if (!img) return new Response('Not found.', { status: 404 });
  return new Response(new Uint8Array(img.data), {
    headers: {
      'Content-Type': img.mime,
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(img.fileName)}`,
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
