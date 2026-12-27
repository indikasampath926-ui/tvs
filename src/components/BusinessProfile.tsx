'use client';

import { createContext, useContext } from 'react';
import { DEFAULT_BUSINESS, businessLogoUrl, type BusinessProfile } from '@/lib/business';

const Ctx = createContext<BusinessProfile>(DEFAULT_BUSINESS);

/** Gives every page the Business Profile from Settings (loaded once in the root layout). */
export function BusinessProfileProvider({ profile, children }: { profile: BusinessProfile; children: React.ReactNode }) {
  return <Ctx.Provider value={profile}>{children}</Ctx.Provider>;
}

/** The shop details for invoice / quotation headers and shared messages. */
export function useBusiness(): BusinessProfile {
  return useContext(Ctx);
}

/** The uploaded logo (nothing when there is none). Sized for document headers; same-origin, so PDFs made from the page include it. */
export function BusinessLogo({ biz, className = 'h-14 max-w-[120px]' }: { biz?: BusinessProfile; className?: string }) {
  const ctx = useBusiness();
  const url = businessLogoUrl(biz ?? ctx);
  if (!url) return null;
  return <img src={url} alt={`${(biz ?? ctx).name} logo`} className={`shrink-0 object-contain ${className}`} />;
}
