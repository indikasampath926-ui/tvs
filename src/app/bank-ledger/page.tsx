import { getBankTransactions, getBanks, getCashOpening } from '@/lib/data';
import { isoDate } from '@/lib/format';
import { requirePage } from '@/lib/session';
import { BankLedgerView } from './BankLedgerView';

export default async function BankLedgerPage() {
  await requirePage('bank');
  const [banks, txns, cashInHand] = await Promise.all([getBanks(), getBankTransactions(), getCashOpening(isoDate(1))]);
  return <BankLedgerView banks={banks} txns={txns} cashInHand={cashInHand} />;
}
