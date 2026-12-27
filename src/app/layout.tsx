import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { GARAGE } from '@/lib/config';
import { AppShell } from '@/components/AppShell';
import { ToastProvider } from '@/components/Toast';
import { getNavCounts } from '@/lib/data';
import type { NavCounts } from '@/lib/types';
import { getSessionUser } from '@/lib/session';
import { getBusinessProfile } from '@/lib/business-profile';
import { DEFAULT_BUSINESS } from '@/lib/business';
import { BusinessProfileProvider } from '@/components/BusinessProfile';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });

export const metadata: Metadata = {
  title: `${GARAGE.shortName} | Bike Garage Management System`,
  description: 'Workshop job cards, quotations, billing, credit ledger, inventory and payroll.',
};

// Every page reads live data from MySQL.
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  let counts: NavCounts | null = null;
  let user: Awaited<ReturnType<typeof getSessionUser>> = null;
  let business = DEFAULT_BUSINESS;
  try {
    user = await getSessionUser();
    counts = await getNavCounts(user);
    business = await getBusinessProfile();
  } catch {
    counts = null; // the page itself shows the connection error
  }

  return (
    // suppressHydrationWarning: browser extensions (QuillBot, ColorZilla…) add attributes to <html>/<body>.
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body className="font-sans antialiased selection:bg-blue-100 selection:text-blue-900" suppressHydrationWarning>
        <ToastProvider>
          <BusinessProfileProvider profile={business}>
          <AppShell counts={counts} user={user && { name: user.name, username: user.username, role: user.role, permissions: user.permissions }}>
            {children}
          </AppShell>
          </BusinessProfileProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
