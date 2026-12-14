import { getBankCategories, getBankTransactions, getBanks } from '@/lib/data';
import { requirePage } from '@/lib/session';
import { BankLedgerView } from './BankLedgerView';

export default async function BankLedgerPage() {
  await requirePage('bank');
  const [banks, txns, categories] = await Promise.all([getBanks(), getBankTransactions(), getBankCategories()]);
  return <BankLedgerView banks={banks} txns={txns} categories={categories.map(({ name, kind }) => ({ name, kind }))} />;
}
