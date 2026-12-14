'use client';

import { useEffect, useState } from 'react';
import { listPaymentBanks } from '@/actions/bank';

export type PaymentBank = { id: number; label: string };

/** The shop's banks (Bank Ledger), loaded when a payment form mounts — Card / Bank Transfer payments pick one. */
export function usePaymentBanks(): PaymentBank[] {
  const [banks, setBanks] = useState<PaymentBank[]>([]);
  useEffect(() => {
    let alive = true;
    listPaymentBanks()
      .then((list) => alive && setBanks(list))
      .catch(() => {}); // no list → payments are saved without a bank
    return () => {
      alive = false;
    };
  }, []);
  return banks;
}
