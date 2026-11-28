'use client';

import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { updateCustomer } from '@/actions/customers';
import { Modal, ModalFooter, btn, formToObject, inputCls, labelCls, useAction } from '@/components/ui';
import type { Customer } from '@/lib/types';

export function EditCustomerButton({ customer }: { customer: Customer }) {
  const [open, setOpen] = useState(false);
  const { pending, run } = useAction();
  return (
    <>
      <button onClick={() => setOpen(true)} className={btn('secondary', 'sm')}>
        <Pencil className="h-3.5 w-3.5" /> Edit Details
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Edit Customer Details" size="max-w-lg">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = formToObject(e.currentTarget);
            run(() => updateCustomer(customer.id, { name: f.name, phone: f.phone, nic: f.nic, address: f.address }), () => setOpen(false));
          }}
          className="space-y-3 p-6"
        >
          <div>
            <label className={labelCls}>Full Name *</label>
            <input required name="name" defaultValue={customer.name} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Mobile Number *</label>
            <input required name="phone" defaultValue={customer.phone} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>NIC Number</label>
            <input name="nic" defaultValue={customer.nic ?? ''} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Address</label>
            <input name="address" defaultValue={customer.address ?? ''} className={inputCls} />
          </div>
          <ModalFooter onCancel={() => setOpen(false)} submitLabel="Save Changes" pending={pending} />
        </form>
      </Modal>
    </>
  );
}
