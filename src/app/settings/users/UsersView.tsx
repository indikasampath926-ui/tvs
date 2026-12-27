'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Building2, Eye, EyeOff, KeyRound, Pencil, Search, ShieldCheck, UserPlus } from 'lucide-react';
import { createSystemUser, resetSystemUserPassword, saveUserPrivileges, setSystemUserActive, updateSystemUser } from '@/actions/users';
import { useCan, useSessionUser } from '@/components/Permissions';
import { MODULES, PERM_ACTIONS, PERM_ACTION_LABELS, ROLE_DEFAULTS, resolvePermissions, type PermAction, type Permissions } from '@/lib/permissions';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, formToObject, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { useBusiness } from '@/components/BusinessProfile';
import { formatDateTime } from '@/lib/format';
import { ROLE_DESCRIPTIONS, USER_ROLES, type SystemUser, type UserRole } from '@/lib/types';

const ROLE_CLS: Record<UserRole, string> = {
  Admin: 'border-violet-200 bg-violet-50 text-violet-700',
  Manager: 'border-blue-200 bg-blue-50 text-blue-700',
  Cashier: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Mechanic: 'border-amber-200 bg-amber-50 text-amber-800',
};

export function UsersView({ users }: { users: SystemUser[] }) {
  const [q, setQ] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [resetId, setResetId] = useState<number | null>(null);
  const [privId, setPrivId] = useState<number | null>(null);
  const can = useCan();
  const isAdmin = useSessionUser()?.role === 'Admin';
  const { pending, run } = useAction();

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? users.filter((u) => [u.name, u.username, u.email ?? '', u.role].some((v) => v.toLowerCase().includes(s))) : users;
  }, [users, q]);
  const editing = users.find((u) => u.id === editId) ?? null;
  const resetting = users.find((u) => u.id === resetId) ?? null;
  const privUser = users.find((u) => u.id === privId) ?? null;
  const activeCount = users.filter((u) => u.isActive).length;
  const biz = useBusiness();

  return (
    <>
      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center`}>
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">System Users</h2>
            <p className="text-xs text-slate-500">
              {activeCount} active of {users.length} users who can sign in to {biz.name}
            </p>
          </div>
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, username, role…" className={`${inputCls} w-56 py-1.5 pl-8 text-xs`} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2 self-start sm:self-auto">
          {can('settings') && (
            <Link href="/settings/business" className={btn('secondary')}>
              <Building2 className="h-4 w-4" /> Business Profile
            </Link>
          )}
          {can('users', 'add') && (
            <button onClick={() => setCreateOpen(true)} className={btn('primary')}>
              <UserPlus className="h-4 w-4" /> Create New User
            </button>
          )}
        </div>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Username</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 && (
                <EmptyRow colSpan={7}>{users.length === 0 ? 'No system users yet — create the first Admin user.' : 'No users match your search.'}</EmptyRow>
              )}
              {filtered.map((u) => (
                <tr key={u.id} className={`hover:bg-slate-50/70 ${u.isActive ? '' : 'opacity-60'}`}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                        {u.name
                          .split(/\s+/)
                          .map((w) => w[0])
                          .slice(0, 2)
                          .join('')
                          .toUpperCase()}
                      </div>
                      <span className="font-semibold text-slate-900">{u.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">@{u.username}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div>{u.email || '—'}</div>
                    {u.phone && <div className="text-slate-400">{u.phone}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <Badge cls={ROLE_CLS[u.role]}>{u.role}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <Badge cls={u.isActive ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-100 text-slate-500'}>
                      {u.isActive ? 'Active' : 'Disabled'}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-500">{formatDateTime(u.createdAt)}</td>
                  <td className="space-x-1.5 px-4 py-3 text-right whitespace-nowrap">
                    {isAdmin && (
                      <button onClick={() => setPrivId(u.id)} className={btn('secondary', 'sm')} title="Privileges">
                        <ShieldCheck className="h-3.5 w-3.5" /> Privileges
                      </button>
                    )}
                    {can('users', 'edit') && (
                      <>
                        <button onClick={() => setEditId(u.id)} className={btn('secondary', 'sm')} title="Edit user">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button onClick={() => setResetId(u.id)} className={btn('secondary', 'sm')} title="Reset password">
                          <KeyRound className="h-3.5 w-3.5" />
                        </button>
                        <button
                          disabled={pending}
                          onClick={() => run(() => setSystemUserActive(u.id, !u.isActive))}
                          className={btn(u.isActive ? 'secondary' : 'success', 'sm')}
                        >
                          {u.isActive ? 'Disable' : 'Activate'}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create New System User">
        <UserForm onClose={() => setCreateOpen(false)} />
      </Modal>
      <Modal open={!!editing} onClose={() => setEditId(null)} title={`Edit User — @${editing?.username ?? ''}`}>
        {editing && <UserForm user={editing} onClose={() => setEditId(null)} />}
      </Modal>
      <Modal open={!!privUser} onClose={() => setPrivId(null)} title={`Privileges — ${privUser?.name ?? ''} (@${privUser?.username ?? ''})`} size="max-w-3xl">
        {privUser && <PrivilegesForm user={privUser} onClose={() => setPrivId(null)} />}
      </Modal>
      <Modal open={!!resetting} onClose={() => setResetId(null)} title={`Reset Password — @${resetting?.username ?? ''}`} size="max-w-md">
        {resetting && <ResetPasswordForm user={resetting} onClose={() => setResetId(null)} />}
      </Modal>
    </>
  );
}

function PasswordFields({ label = 'Password' }: { label?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div>
        <label className={labelCls}>{label} *</label>
        <div className="relative">
          <input required name="password" type={show ? 'text' : 'password'} autoComplete="new-password" className={`${inputCls} pr-9`} />
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShow((s) => !s)}
            className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600"
          >
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </div>
      <div>
        <label className={labelCls}>Confirm {label} *</label>
        <input required name="confirm" type={show ? 'text' : 'password'} autoComplete="new-password" className={inputCls} />
      </div>
    </div>
  );
}

function passwordError(f: Record<string, string>): string | null {
  return f.password !== f.confirm ? 'Passwords do not match.' : null;
}

function UserForm({ user, onClose }: { user?: SystemUser; onClose: () => void }) {
  const { pending, run } = useAction();
  const [role, setRole] = useState<UserRole>(user?.role ?? 'Cashier');
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = formToObject(e.currentTarget);
        if (!user) {
          const err = passwordError(f);
          setError(err);
          if (err) return;
        }
        const details = { name: f.name, email: f.email, phone: f.phone, role };
        run(() => (user ? updateSystemUser(user.id, details) : createSystemUser({ ...details, username: f.username, password: f.password })), onClose);
      }}
      className="space-y-4 p-6"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Full Name *</label>
          <input required name="name" defaultValue={user?.name} placeholder="e.g. Nadeesha Fernando" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Username *{user && <> <InfoTip>Usernames can&apos;t be changed.</InfoTip></>}</label>
          <input
            required={!user}
            name="username"
            defaultValue={user?.username}
            disabled={!!user}
            placeholder="e.g. nadeesha"
            pattern="[A-Za-z0-9._\-]{3,50}"
            title="3–50 characters: letters, numbers, dot, dash or underscore"
            autoComplete="off"
            className={`${inputCls} lowercase`}
          />
        </div>
        <div>
          <label className={labelCls}>Email</label>
          <input name="email" type="email" defaultValue={user?.email ?? ''} placeholder="Optional" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Phone</label>
          <input name="phone" defaultValue={user?.phone ?? ''} placeholder="Optional" className={inputCls} />
        </div>
      </div>

      <div>
        <label className={labelCls}>Role *</label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {USER_ROLES.map((r) => (
            <label
              key={r}
              className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-xs transition-colors ${
                role === r ? 'border-blue-500 bg-blue-50/60' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} className="mt-0.5" />
              <span>
                <span className="block font-semibold text-slate-900">{r}</span>
                <span className="text-slate-500">{ROLE_DESCRIPTIONS[r]}</span>
              </span>
            </label>
          ))}
        </div>
      </div>

      {!user && <PasswordFields />}
      {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

      <ModalFooter onCancel={onClose} submitLabel={user ? 'Save Changes' : 'Create User'} pending={pending} />
    </form>
  );
}

function ResetPasswordForm({ user, onClose }: { user: SystemUser; onClose: () => void }) {
  const { pending, run } = useAction();
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = formToObject(e.currentTarget);
        const err = passwordError(f);
        setError(err);
        if (!err) run(() => resetSystemUserPassword(user.id, f.password), onClose);
      }}
      className="space-y-4 p-6"
    >
      <p className="text-xs text-slate-600">
        Set a new password for <strong>{user.name}</strong>. Share it with them securely.
      </p>
      <PasswordFields label="New Password" />
      {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
      <ModalFooter onCancel={onClose} submitLabel="Reset Password" pending={pending} />
    </form>
  );
}

/** Tick View / Add / Edit / Delete per section for one user. */
function PrivilegesForm({ user, onClose }: { user: SystemUser; onClose: () => void }) {
  const { pending, run } = useAction();
  const [perms, setPerms] = useState<Permissions>(() => resolvePermissions(user.role, user.permissions));
  const isAdminUser = user.role === 'Admin';
  const has = (m: (typeof MODULES)[number]['key'], a: PermAction) => !!perms[m]?.includes(a);
  const toggle = (m: (typeof MODULES)[number]['key'], a: PermAction) =>
    setPerms((p) => {
      const cur = new Set(p[m] ?? []);
      if (cur.has(a)) {
        cur.delete(a);
        if (a === 'view') cur.clear(); // no View = nothing else either
      } else {
        cur.add(a);
        cur.add('view'); // any action needs View
      }
      return { ...p, [m]: PERM_ACTIONS.filter((x) => cur.has(x)) };
    });
  const setAll = (on: boolean) => setPerms(on ? (Object.fromEntries(MODULES.map((m) => [m.key, [...m.actions]])) as Permissions) : {});

  return (
    <div className="space-y-4 p-6">
      {isAdminUser ? (
        <p className="rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-800">
          {user.name} is an <strong>Admin</strong> — Admins always have every privilege. Change the role (✎) to set custom privileges.
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Role: <strong className="text-slate-800">{user.role}</strong> • {user.permissions ? 'Custom privileges' : 'Using the role defaults'}
          </span>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => setAll(true)} className={btn('secondary', 'sm')}>
              Tick all
            </button>
            <button type="button" onClick={() => setAll(false)} className={btn('secondary', 'sm')}>
              Clear all
            </button>
            <button type="button" onClick={() => setPerms(ROLE_DEFAULTS[user.role])} className={btn('secondary', 'sm')}>
              {user.role} defaults
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className={theadRowCls}>
              <th className="px-3 py-2.5">
                Section{' '}
                <InfoTip>
                  View opens the page. Add, Edit and Delete allow those buttons (e.g. Delete on job cards and bikes). Changes apply the next time the user opens a
                  page.
                </InfoTip>
              </th>
              {PERM_ACTIONS.map((a) => (
                <th key={a} className="w-20 px-2 py-2.5 text-center">
                  {PERM_ACTION_LABELS[a]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {MODULES.map((m) => (
              <tr key={m.key} className="hover:bg-slate-50/70">
                <td className="px-3 py-2 text-xs font-medium text-slate-800">{m.label}</td>
                {PERM_ACTIONS.map((a) => (
                  <td key={a} className="px-2 py-2 text-center">
                    {(m.actions as readonly PermAction[]).includes(a) ? (
                      <input
                        type="checkbox"
                        disabled={isAdminUser}
                        checked={isAdminUser || has(m.key, a)}
                        onChange={() => toggle(m.key, a)}
                        className="h-4 w-4 cursor-pointer accent-blue-600 disabled:cursor-default"
                        aria-label={`${PERM_ACTION_LABELS[a]} ${m.label}`}
                      />
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {isAdminUser ? (
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className={btn('secondary')}>
            Close
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
          {user.permissions ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => saveUserPrivileges(user.id, null), onClose)}
              className="text-xs font-medium text-slate-500 hover:text-blue-600 hover:underline"
            >
              Go back to {user.role} defaults
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={btn('secondary')}>
              Cancel
            </button>
            <button type="button" disabled={pending} onClick={() => run(() => saveUserPrivileges(user.id, perms), onClose)} className={btn('primary')}>
              <ShieldCheck className="h-4 w-4" /> Save Privileges
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
