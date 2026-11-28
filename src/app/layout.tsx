import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { AppShell } from '@/components/AppShell';
import { ToastProvider } from '@/components/Toast';
import { getNavCounts } from '@/lib/data';
import type { NavCounts } from '@/lib/types';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });

export const metadata: Metadata = {
  title: 'MotoCare Pro | Bike Garage Management System',
  description: 'Workshop job cards, quotations, billing, credit ledger, inventory and payroll.',
};

// Every page reads live data from MySQL.
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  let counts: NavCounts | null = null;
  try {
    counts = await getNavCounts();
  } catch {
    counts = null; // the page itself shows the connection error
  }

  return (
    // suppressHydrationWarning: browser extensions (QuillBot, ColorZilla…) add attributes to <html>/<body>.
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body className="font-sans antialiased selection:bg-blue-100 selection:text-blue-900" suppressHydrationWarning>
        <ToastProvider>
          <AppShell counts={counts}>{children}</AppShell>
        </ToastProvider>
      </body>
    </html>
  );
}
