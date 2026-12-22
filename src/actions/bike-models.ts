'use server';

import { getSessionUser, requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, id, runAction, text } from '@/lib/action-utils';
import type { FuelType } from '@/lib/types';
import { holdForApproval } from '@/lib/approvals';

/** The Model dropdown: the list from Settings → Bike Models, with each model's bike type. */
export async function listBikeModels(): Promise<{ name: string; fuelType: FuelType | null }[]> {
  if (!(await getSessionUser())) return [];
  return query<{ name: string; fuelType: FuelType | null }>('SELECT name, fuel_type AS fuelType FROM bike_models ORDER BY name');
}

function cleanFuel(v: unknown, required: boolean): FuelType | null {
  if (v === 'Petrol' || v === 'EV') return v;
  if (required) throw new UserError('Select the bike type: Petrol or EV.');
  return null;
}

async function findName(modelId: number) {
  const [row] = await query<{ name: string }>('SELECT name FROM bike_models WHERE id = ?', [modelId]);
  if (!row) throw new UserError('Bike model not found.');
  return row.name;
}

async function assertUnique(name: string, exceptId = 0) {
  const [dup] = await query<{ name: string }>('SELECT name FROM bike_models WHERE name = ? AND id <> ?', [name, exceptId]);
  if (dup) throw new UserError(`"${dup.name}" is already in the list.`);
}

/** New model (Settings → Bike Models, or the "New" button in the registration form). The bike type is required. */
export async function addBikeModel(name: string, fuelType: FuelType) {
  return runAction(async () => {
    await requirePermission('settings', 'add');
    const model = text(name, 'Model name', { required: true, max: 100 }).replace(/\s+/g, ' ');
    const fuel = cleanFuel(fuelType, true);
    await assertUnique(model);
    await execute('INSERT INTO bike_models (name, fuel_type) VALUES (?, ?)', [model, fuel]);
    await logActivity(undefined, 'Settings', `Added bike model "${model}" (${fuel})`);
    return `Added "${model}"`;
  });
}

/** Rename and/or set the bike type. The bikes that use this model follow both changes. */
export async function updateBikeModel(modelId: number, name: string, fuelType: FuelType | null) {
  return runAction(async () => {
    await requirePermission('settings', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('bike-models.updateBikeModel', [modelId, name, fuelType]);
    if (held) return held;
    const mid = id(modelId, 'Bike model');
    const old = await findName(mid);
    const model = text(name, 'Model name', { required: true, max: 100 }).replace(/\s+/g, ' ');
    const fuel = cleanFuel(fuelType, false);
    await assertUnique(model, mid);
    return withTransaction(async (conn) => {
      await execute('UPDATE bike_models SET name = ?, fuel_type = ? WHERE id = ?', [model, fuel, mid], conn);
      await execute('UPDATE bikes SET make_model = ?, fuel_type = ? WHERE make_model = ?', [model, fuel, old], conn);
      await logActivity(conn, 'Settings', `Updated bike model "${old}"${old !== model ? ` → "${model}"` : ''} (${fuel ?? 'type not set'})`);
      return `Saved "${model}"`;
    });
  });
}

/** Bikes keep their model text, so deleting a model from the list never changes registered bikes. */
export async function deleteBikeModel(modelId: number) {
  return runAction(async () => {
    await requirePermission('settings', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('bike-models.deleteBikeModel', [modelId]);
    if (held) return held;
    const mid = id(modelId, 'Bike model');
    const name = await findName(mid);
    await execute('DELETE FROM bike_models WHERE id = ?', [mid]);
    await logActivity(undefined, 'Settings', `Deleted bike model "${name}"`);
    return `Deleted "${name}"`;
  });
}
