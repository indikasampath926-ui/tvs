'use client';

import { useState } from 'react';
import { receiveWarrantyItem } from '@/actions/warranty-stock';
import { ModalFooter, inputCls, labelCls, useAction } from '@/components/ui';
import { isoDate } from '@/lib/format';
import type { WarrantyItem } from '@/lib/warranty-stock';

/** An ordered replacement part has arrived: routes it into Replacement Stock (never retail stock). */
export function ReceivePartForm({ item, onClose }: { item: WarrantyItem; onClose: () => void }) {
  const { pending, run } = useAction();
  const [date, setDate] = useState(isoDate());
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => receiveWarrantyItem(item.id, date), onClose);
      }}
      className="space-y-4 p-6"
    >
      <p className="text-sm text-slate-700">
        {item.qty} × <strong>{item.partName}</strong> ({item.sku}) for <strong>{item.plateNumber}</strong>
        {item.claimNumber && <> — claim {item.claimNumber}</>} goes into <strong>Replacement Stock</strong>. It is not added to Retail Stock and can&apos;t be
        sold.
      </p>
      <div className="max-w-xs">
        <label className={labelCls}>Received Date *</label>
        <input required type="date" min={item.orderedDate ?? undefined} max={isoDate()} value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
      </div>
      <ModalFooter onCancel={onClose} submitLabel="Receive into Replacement Stock" pending={pending} />
    </form>
  );
}
