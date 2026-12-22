// Server-only: set while an Admin's approval applies a held change, so the action runs instead of being held again,
// and the Activity History names who asked for it.
import { AsyncLocalStorage } from 'node:async_hooks';

export interface ApprovalRun {
  requestId: number;
  requestedBy: string;
  approvedBy: string;
}

export const approvalRun = new AsyncLocalStorage<ApprovalRun>();
