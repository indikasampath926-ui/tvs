// User privileges: per section (module), which of View / Add / Edit / Delete a user may do.
// Shared by the server (enforcement) and the browser (hiding menu items and buttons).
import type { UserRole } from './types';

export const PERM_ACTIONS = ['view', 'add', 'edit', 'delete'] as const;
export type PermAction = (typeof PERM_ACTIONS)[number];

export const PERM_ACTION_LABELS: Record<PermAction, string> = { view: 'View', add: 'Add', edit: 'Edit', delete: 'Delete' };

export const MODULES = [
  { key: 'dashboard', label: 'Dashboard', path: '/', actions: ['view'] },
  { key: 'reminders', label: 'Service Reminders', path: '/reminders', actions: PERM_ACTIONS },
  { key: 'customers', label: 'Bike Registration (Customers & Bikes)', path: '/customers', actions: PERM_ACTIONS },
  { key: 'jobs', label: 'Job Cards', path: '/job-cards', actions: PERM_ACTIONS },
  { key: 'quotations', label: 'Quotations & Estimates', path: '/quotations', actions: ['view', 'add', 'edit'] },
  { key: 'billing', label: 'Invoices & Credit Ledger', path: '/billing', actions: ['view', 'add', 'edit'] },
  { key: 'parts_sales', label: 'Parts Sales (sales & Manage Bill)', path: '/parts-sales', actions: PERM_ACTIONS },
  { key: 'bank', label: 'Bank Ledger', path: '/bank-ledger', actions: PERM_ACTIONS },
  { key: 'cashbook', label: 'Cash Ledger', path: '/cash-book', actions: PERM_ACTIONS },
  { key: 'inventory', label: 'Spare Parts Stock', path: '/inventory', actions: PERM_ACTIONS },
  { key: 'purchases', label: 'Purchases (Supplier Invoices, Payments & Cheques)', path: '/inventory/purchases', actions: PERM_ACTIONS },
  { key: 'payroll', label: 'Staff & Payroll', path: '/payroll', actions: PERM_ACTIONS },
  { key: 'attendance', label: 'Staff Attendance', path: '/payroll/attendance', actions: ['view', 'edit'] },
  { key: 'parts_incentive', label: 'Parts Incentive', path: '/payroll/parts-incentive', actions: ['view', 'edit'] },
  { key: 'reports', label: 'Reports', path: '/reports', actions: ['view'] },
  { key: 'settings', label: 'Settings (Service Types, Bike Models, Suppliers, Cash Categories, Activity)', path: '/settings', actions: PERM_ACTIONS },
  { key: 'users', label: 'System Users', path: '/settings/users', actions: ['view', 'add', 'edit'] },
] as const satisfies readonly { key: string; label: string; path: string; actions: readonly PermAction[] }[];

export type ModuleKey = (typeof MODULES)[number]['key'];
export type Permissions = Partial<Record<ModuleKey, PermAction[]>>;

const ALL: PermAction[] = [...PERM_ACTIONS];
const full = (): Permissions => Object.fromEntries(MODULES.map((m) => [m.key, [...m.actions]])) as Permissions;

/** Starting privileges for each role (used until an Admin ticks a user's own privileges). */
export const ROLE_DEFAULTS: Record<UserRole, Permissions> = {
  Admin: full(),
  Manager: (() => {
    const p = full();
    delete p.users;
    return p;
  })(),
  Cashier: {
    dashboard: ['view'],
    reminders: ['view', 'add', 'edit'],
    customers: ['view', 'add', 'edit'],
    jobs: ['view', 'add', 'edit'],
    quotations: ['view', 'add', 'edit'],
    billing: ['view', 'add', 'edit'],
    parts_sales: ['view', 'add'],
    cashbook: ['view', 'add'],
    inventory: ['view'],
    purchases: ['view'],
  },
  Mechanic: {
    dashboard: ['view'],
    reminders: ['view'],
    customers: ['view'],
    jobs: ['view', 'edit'],
    inventory: ['view'],
    purchases: ['view'],
  },
};

/** Keeps only known sections / actions; anything else in stored JSON is dropped. View is implied by any other action. */
export function cleanPermissions(raw: unknown): Permissions {
  const out: Permissions = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const m of MODULES) {
    const list = (raw as Record<string, unknown>)[m.key];
    if (!Array.isArray(list)) continue;
    const allowed = (m.actions as readonly PermAction[]).filter((a) => list.includes(a));
    if (allowed.length && !allowed.includes('view')) allowed.unshift('view');
    if (allowed.length) out[m.key] = allowed;
  }
  return out;
}

/** A user's effective privileges: Admin = everything; otherwise their own ticks, or their role's defaults if never set. */
export function resolvePermissions(role: UserRole, stored: string | null): Permissions {
  if (role === 'Admin') return full();
  if (stored) {
    try {
      const raw = JSON.parse(stored);
      return withInherited(cleanPermissions(raw), raw);
    } catch {
      // fall through to role defaults
    }
  }
  return ROLE_DEFAULTS[role] ?? {};
}

/**
 * Sections split out later. Privileges saved before a section existed don't mention it, so it follows the section it came
 * from (Supplier Invoices ← Spare Parts; Attendance and Parts Incentive ← Staff & Payroll) until an Admin saves the user again.
 */
const INHERIT: { key: ModuleKey; from: ModuleKey; map: Partial<Record<PermAction, PermAction[]>> }[] = [
  { key: 'purchases', from: 'inventory', map: { view: ['view'], add: ['add'], edit: ['edit', 'delete'] } },
  { key: 'attendance', from: 'payroll', map: { view: ['view'], edit: ['edit'] } },
  { key: 'parts_incentive', from: 'payroll', map: { view: ['view'], edit: ['edit'] } },
];

function withInherited(p: Permissions, raw: unknown): Permissions {
  const stored = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  for (const { key, from, map } of INHERIT) {
    if (key in stored || !p[from]) continue;
    const list = [...new Set(p[from]!.flatMap((a) => map[a] ?? []))];
    if (list.length) p[key] = list;
  }
  return p;
}

/** For saving: every section written out (unticked = []), so a section added later never gets privileges by itself. */
export function explicitPermissions(p: Permissions): Record<ModuleKey, PermAction[]> {
  const clean = cleanPermissions(p);
  return Object.fromEntries(MODULES.map((m) => [m.key, clean[m.key] ?? []])) as Record<ModuleKey, PermAction[]>;
}

export function hasPerm(perms: Permissions | null | undefined, module: ModuleKey, action: PermAction = 'view'): boolean {
  return !!perms?.[module]?.includes(action);
}

/** Which section a page path belongs to (longest matching path wins). */
export function moduleForPath(pathname: string): ModuleKey | null {
  let best: { key: ModuleKey; len: number } | null = null;
  for (const m of MODULES) {
    const match = m.path === '/' ? pathname === '/' : pathname === m.path || pathname.startsWith(m.path + '/');
    if (match && (!best || m.path.length > best.len)) best = { key: m.key, len: m.path.length };
  }
  return best?.key ?? null;
}

export { ALL as ALL_PERM_ACTIONS };
