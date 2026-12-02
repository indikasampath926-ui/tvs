import { InventoryTabs } from './InventoryTabs';

export default function InventoryLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <InventoryTabs />
      {children}
    </>
  );
}
