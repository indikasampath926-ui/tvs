import { getBikes, getServiceCategories, getServiceReminders } from '@/lib/data';
import { RemindersView } from './RemindersView';

export default async function RemindersPage() {
  const [reminders, bikes, serviceCategories] = await Promise.all([getServiceReminders(), getBikes(), getServiceCategories()]);
  return <RemindersView reminders={reminders} bikes={bikes} serviceCategories={serviceCategories} />;
}
