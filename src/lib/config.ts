// Business details shown in the menu and printed on quotations, invoices and payslips.
// Each company's deployment sets its own in the environment (Vercel → Settings → Environment Variables);
// NEXT_PUBLIC_ values are built into the app, so redeploy after changing them.
export const GARAGE = {
  name: process.env.NEXT_PUBLIC_SHOP_NAME || 'MotoCare Pro Service Center',
  shortName: process.env.NEXT_PUBLIC_SHOP_SHORT_NAME || 'MotoCare Pro',
  address: process.env.NEXT_PUBLIC_SHOP_ADDRESS || 'No. 112, High Level Road, Kuruwita',
  phone: process.env.NEXT_PUBLIC_SHOP_PHONE || '045 226 8900',
};

// Until authentication is added, every action is recorded against this user.
export const CURRENT_USER = {
  name: 'Kasun Perera',
  role: 'Workshop Manager',
  initials: 'KP',
};
