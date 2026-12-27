'use client';

import { useRef, useState } from 'react';
import { Building2, ImageUp, RotateCcw, Save, Trash2 } from 'lucide-react';
import { removeBusinessLogo, updateBusinessProfile, uploadBusinessLogo } from '@/actions/business-profile';
import { BusinessLogo } from '@/components/BusinessProfile';
import { useToast } from '@/components/Toast';
import { btn, cardCls, inputCls, labelCls, useAction } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { BUSINESS_LIMITS, LOGO_TYPES, MAX_LOGO_BYTES, businessContactLine, type BusinessProfile } from '@/lib/business';

/** Settings → Business Profile: the shop details printed at the top of invoices and quotations. */
export function BusinessProfileView({ profile, canEdit }: { profile: BusinessProfile; canEdit: boolean }) {
  const { pending, run } = useAction();
  const initial = { name: profile.name, address: profile.address, phone: profile.phone, email: profile.email };
  const [f, setF] = useState(initial);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((v) => ({ ...v, [k]: e.target.value }));
  const changed = (Object.keys(f) as (keyof typeof f)[]).some((k) => f[k].trim() !== initial[k]);
  const preview: BusinessProfile = { ...profile, ...f };
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const pickLogo = (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    const type = file.type.toLowerCase() === 'image/jpg' ? 'image/jpeg' : file.type.toLowerCase();
    if (!LOGO_TYPES.includes(type)) return toast('The logo must be a PNG or JPG image.', 'error');
    if (file.size > MAX_LOGO_BYTES) return toast(`The logo is too large — at most ${MAX_LOGO_BYTES / 1024 / 1024} MB.`, 'error');
    const fd = new FormData();
    fd.set('logo', file);
    run(() => uploadBusinessLogo(fd));
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => updateBusinessProfile(f));
        }}
        className={`${cardCls} space-y-4 p-5`}
      >
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <Building2 className="h-4 w-4 text-blue-600" /> Business Profile
          <InfoTip>
            These details are printed at the top of every invoice and quotation, and in WhatsApp messages and reports. Saved changes show on invoices
            opened from then on — including old invoices when they are printed again.
            {!canEdit && ' Only an Admin can change them.'}
          </InfoTip>
        </h2>
        <fieldset disabled={!canEdit || pending} className="space-y-4">
          <div>
            <label className={labelCls}>Business Name *</label>
            <input required value={f.name} onChange={set('name')} maxLength={BUSINESS_LIMITS.name} placeholder="e.g. RSM Motors" className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Address</label>
            <textarea rows={2} value={f.address} onChange={set('address')} maxLength={BUSINESS_LIMITS.address} placeholder="No., street, town" className={inputCls} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Contact Number</label>
              <input type="tel" value={f.phone} onChange={set('phone')} maxLength={BUSINESS_LIMITS.phone} placeholder="e.g. 045 226 8900" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Email</label>
              <input type="email" value={f.email} onChange={set('email')} maxLength={BUSINESS_LIMITS.email} placeholder="e.g. info@shop.lk" className={inputCls} />
            </div>
          </div>
        </fieldset>
        {canEdit && (
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button type="button" disabled={!changed || pending} onClick={() => setF(initial)} className={btn('secondary')}>
              <RotateCcw className="h-4 w-4" /> Undo changes
            </button>
            <button type="submit" disabled={!changed || pending || !f.name.trim()} className={btn('primary')}>
              <Save className="h-4 w-4" /> {pending ? 'Saving…' : 'Save'}
            </button>
          </div>
        )}
      </form>

      <div className="space-y-4">
      {/* Logo */}
      <div className={`${cardCls} p-5`}>
        <p className="mb-3 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
          Logo
          <InfoTip>PNG or JPG, at most {MAX_LOGO_BYTES / 1024 / 1024} MB. Shown at the top left of invoices and quotations (and their PDFs). A wide or square logo with a plain background prints best.</InfoTip>
        </p>
        <div className="flex items-center gap-4">
          <div className="flex h-20 w-32 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50">
            {profile.logoVersion ? <BusinessLogo biz={profile} className="h-16 max-w-[112px]" /> : <span className="text-[11px] text-slate-400">No logo</span>}
          </div>
          {canEdit && (
            <div className="flex flex-col gap-2">
              <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => pickLogo(e.target.files?.[0])} />
              <button type="button" disabled={pending} onClick={() => fileRef.current?.click()} className={btn('secondary', 'sm')}>
                <ImageUp className="h-4 w-4" /> {profile.logoVersion ? 'Replace logo' : 'Upload logo'}
              </button>
              {profile.logoVersion && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => confirm('Remove the logo from invoices and quotations?') && run(() => removeBusinessLogo())}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Live preview of the invoice header */}
      <div className={`${cardCls} p-5`}>
        <p className="mb-3 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Invoice header preview</p>
        <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 p-4">
          <div className="flex min-w-0 items-start gap-3">
            <BusinessLogo biz={preview} className="h-12 max-w-[96px]" />
            <div className="min-w-0">
              <h3 className="truncate text-lg font-bold text-slate-900">{preview.name || '—'}</h3>
              <p className="mt-0.5 text-xs break-words text-slate-500">{businessContactLine(preview) || '—'}</p>
            </div>
          </div>
          <span className="shrink-0 rounded bg-emerald-50 px-2 py-1 text-[10px] font-bold tracking-wider text-emerald-700 uppercase">Official Invoice</span>
        </div>
      </div>
      </div>
    </div>
  );
}
