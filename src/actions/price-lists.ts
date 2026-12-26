'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query } from '@/lib/db';
import { UserError, id, runAction, text } from '@/lib/action-utils';
import type { ActionResult } from '@/lib/types';
import {
  MAX_PRICE_LIST_IMAGE_BYTES,
  MAX_PRICE_LIST_IMAGES,
  PRICE_LIST_IMAGE_TYPES,
  type PriceListImport,
  type PriceListImportStatus,
} from '@/lib/price-list';

/**
 * Price list updates: every Spare Parts import is recorded, with the reference images (e.g. a screenshot of the
 * supplier's price list) attached to it, so anyone can later see what the prices were updated from.
 */

/** Start the record of an import (before its rows are sent); the rows' batches add their counts to it. */
export async function startPriceListImport(input: { fileName: string; columns: string; note?: string }): Promise<ActionResult & { id?: number }> {
  let newId = 0;
  const res = await runAction(async () => {
    const user = await requirePermission('inventory', 'add');
    const fileName = text(input?.fileName, 'File name', { required: true, max: 200 });
    const columns = text(input?.columns, 'Columns', { max: 255 });
    const note = text(input?.note, 'Note', { max: 255 }) || null;
    const r = await execute('INSERT INTO price_list_imports (file_name, columns_text, note, imported_by) VALUES (?, ?, ?, ?)', [
      fileName,
      columns,
      note,
      user.name.slice(0, 100),
    ]);
    newId = r.insertId;
    return 'Started';
  });
  return res.ok ? { ...res, id: newId } : res;
}

/** The file's first bytes must match its type (so only real pictures are stored and served). */
function looksLike(mime: string, b: Uint8Array) {
  const at = (sig: number[], off = 0) => sig.every((v, i) => b[off + i] === v);
  if (mime === 'image/png') return at([0x89, 0x50, 0x4e, 0x47]);
  if (mime === 'image/jpeg') return at([0xff, 0xd8, 0xff]);
  if (mime === 'image/gif') return at([0x47, 0x49, 0x46, 0x38]);
  if (mime === 'image/webp') return at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8);
  return false;
}

/** Attach one reference image to an import (one request per image, to stay under the upload limit). */
export async function addPriceListImage(form: FormData) {
  return runAction(async () => {
    await requirePermission('inventory', 'add');
    const importId = id(Number(form.get('importId')), 'Price list update');
    const file = form.get('image');
    if (!(file instanceof File) || file.size === 0) throw new UserError('Choose an image to attach.');
    const mime = file.type.toLowerCase();
    if (!PRICE_LIST_IMAGE_TYPES.includes(mime)) throw new UserError('The reference image must be a PNG, JPG, WEBP or GIF picture.');
    if (file.size > MAX_PRICE_LIST_IMAGE_BYTES) throw new UserError(`The image is too large — at most ${MAX_PRICE_LIST_IMAGE_BYTES / 1024 / 1024} MB.`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!looksLike(mime, bytes)) throw new UserError('That file is not a valid picture.');

    const [rec] = await query<{ n: number; fileName: string }>(
      'SELECT i.file_name AS fileName, (SELECT COUNT(*) FROM price_list_images g WHERE g.import_id = i.id) AS n FROM price_list_imports i WHERE i.id = ?',
      [importId],
    );
    if (!rec) throw new UserError('Price list update not found.');
    if (Number(rec.n) >= MAX_PRICE_LIST_IMAGES) throw new UserError(`At most ${MAX_PRICE_LIST_IMAGES} reference images per price list update.`);
    const name = (file.name || 'reference image').slice(0, 200);
    await execute('INSERT INTO price_list_images (import_id, file_name, mime, size_bytes, data) VALUES (?, ?, ?, ?, ?)', [
      importId,
      name,
      mime,
      bytes.length,
      Buffer.from(bytes),
    ]);
    if (form.get('later') === '1') await logActivity(undefined, 'Inventory', `Attached reference image "${name}" to price list update #${importId} (${rec.fileName})`);
    return `Attached ${name}`;
  });
}

/** Called when the last batch is sent (or when the import stopped part-way). */
export async function finishPriceListImport(importId: number, status: Exclude<PriceListImportStatus, 'In progress'>) {
  return runAction(async () => {
    await requirePermission('inventory', 'add');
    const s = status === 'Done' ? 'Done' : 'Incomplete';
    await execute("UPDATE price_list_imports SET status = ? WHERE id = ? AND status = 'In progress'", [s, id(importId, 'Price list update')]);
    return s;
  });
}

/** Remove one reference image (Admin only). */
export async function deletePriceListImage(imageId: number) {
  return runAction(async () => {
    const user = await requirePermission('inventory', 'delete');
    if (user.role !== 'Admin') throw new UserError('Only an Admin can remove a reference image.');
    const iid = id(imageId, 'Image');
    const [img] = await query<{ name: string; importId: number }>('SELECT file_name AS name, import_id AS importId FROM price_list_images WHERE id = ?', [iid]);
    if (!img) throw new UserError('Image not found.');
    await execute('DELETE FROM price_list_images WHERE id = ?', [iid]);
    await logActivity(undefined, 'Inventory', `Removed reference image "${img.name}" from price list update #${img.importId}`);
    return `Removed ${img.name}`;
  });
}

/** The latest price list updates with their images (newest first). */
export async function listPriceListImports(limit = 100): Promise<PriceListImport[]> {
  await requirePermission('inventory', 'view');
  const n = Math.min(Math.max(Math.trunc(Number(limit)) || 100, 1), 500);
  const rows = await query<Omit<PriceListImport, 'images'>>(
    `SELECT id, file_name AS fileName, columns_text AS columns, note, rows_added AS added, rows_updated AS updated,
            status, imported_by AS importedBy, imported_at AS importedAt
       FROM price_list_imports ORDER BY id DESC LIMIT ${n}`,
  );
  if (!rows.length) return [];
  const imgs = await query<{ id: number; importId: number; fileName: string; size: number }>(
    'SELECT id, import_id AS importId, file_name AS fileName, size_bytes AS size FROM price_list_images WHERE import_id IN (?) ORDER BY id',
    [rows.map((r) => r.id)],
  );
  return rows.map((r) => ({
    ...r,
    added: Number(r.added),
    updated: Number(r.updated),
    images: imgs.filter((g) => g.importId === r.id).map((g) => ({ id: g.id, fileName: g.fileName, size: Number(g.size) })),
  }));
}
