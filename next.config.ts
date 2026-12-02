import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['mysql2'],
  experimental: {
    // Inventory CSV/Excel import sends up to 5,000 rows in one request (default limit is 1 MB).
    serverActions: { bodySizeLimit: '5mb' },
  },
  async redirects() {
    // Activity History moved under Settings.
    return [
      { source: '/activity-log', destination: '/settings/activity-log', permanent: true },
      // Staff Attendance moved under Staff & Payroll.
      { source: '/attendance', destination: '/payroll/attendance', permanent: true },
    ];
  },
};

export default nextConfig;
