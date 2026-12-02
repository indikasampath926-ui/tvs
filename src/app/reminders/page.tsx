import { getBikes, getServiceReminders } from '@/lib/data';
import { RemindersView } from './RemindersView';

export default async function RemindersPage() {
  const [reminders, bikes] = await Promise.all([getServiceReminders(), getBikes()]);
  return <RemindersView reminders={reminders} bikes={bikes} />;
}
