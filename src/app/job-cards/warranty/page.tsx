import { getParts, getSuppliers } from '@/lib/data';
import { getWarrantyClaims } from '@/lib/warranty-data';
import { requirePage } from '@/lib/session';
import { WarrantyClaimsView } from './WarrantyClaimsView';

export default async function WarrantyClaimsPage({ searchParams }: { searchParams: Promise<{ claim?: string }> }) {
  await requirePage('jobs');
  const sp = await searchParams;
  const [claims, parts, suppliers] = await Promise.all([getWarrantyClaims(), getParts(), getSuppliers()]);
  return <WarrantyClaimsView claims={claims} parts={parts} suppliers={suppliers} openId={Number(sp.claim) || null} />;
}
