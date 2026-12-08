import { getBikes, getServiceCategories, getServiceReminders } from '@/lib/data';
import { RemindersView } from './RemindersView';
import { requirePage } from '@/lib/session';

export default async function RemindersPage() {
  await requirePage('reminders');
  const [reminders, bikes, serviceCategories] = await Promise.all([getServiceReminders(), getBikes(), getServiceCategories()]);
  return <RemindersView reminders={reminders} bikes={bikes} serviceCategories={serviceCategories} />;
}
