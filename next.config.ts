import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['mysql2'],
  experimental: {
    // Inventory CSV/Excel import sends batches of 2,000 rows (well under this; Vercel itself caps a request at 4.5 MB).
    serverActions: { bodySizeLimit: '5mb' },
  },
  async redirects() {
    // Activity History moved under Settings.
    return [
      { source: '/activity-log', destination: '/settings/activity-log', permanent: true },
      // Staff Attendance moved under Staff & Payroll.
      { source: '/attendance', destination: '/payroll/attendance', permanent: true },
      // Reports moved out of Settings into the menu.
      { source: '/settings/reports', destination: '/reports', permanent: false },
    ];
  },
};

export default nextConfig;
