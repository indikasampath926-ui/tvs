'use client';

import { createContext, useContext } from 'react';
import { hasPerm, type ModuleKey, type PermAction, type Permissions } from '@/lib/permissions';

export type ShellUser = { name: string; username: string; role: string; permissions: Permissions };

const Ctx = createContext<ShellUser | null>(null);

export function PermissionsProvider({ user, children }: { user: ShellUser | null; children: React.ReactNode }) {
  return <Ctx.Provider value={user}>{children}</Ctx.Provider>;
}

export function useSessionUser() {
  return useContext(Ctx);
}

/** `can('jobs', 'delete')` — hides buttons the signed-in user may not use (the server checks again). */
export function useCan() {
  const user = useContext(Ctx);
  return (module: ModuleKey, action: PermAction = 'view') => hasPerm(user?.permissions, module, action);
}
