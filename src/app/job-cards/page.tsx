import { getBikes, getCreditByCustomer, getCustomers, getInvoices, getJobCards, getParts, getReminderNotesByBike, getServiceCategories, getStaff } from '@/lib/data';
import { JobCardsView } from './JobCardsView';
import { requirePage } from '@/lib/session';

export default async function JobCardsPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string; customer?: string; bike?: string }>;
}) {
  await requirePage('jobs');
  const sp = await searchParams;
  const [jobs, customers, bikes, staff, parts, invoices, serviceCategories, creditByCustomer, reminderNotes] = await Promise.all([
    getJobCards(),
    getCustomers(),
    getBikes(),
    getStaff(),
    getParts(),
    getInvoices({ jobOnly: true }),
    getServiceCategories(),
    getCreditByCustomer(),
    getReminderNotesByBike(),
  ]);
  const newJob = sp.new ? { customerId: Number(sp.customer) || undefined, bikeId: Number(sp.bike) || undefined } : null;

  return <JobCardsView jobs={jobs} customers={customers} bikes={bikes} staff={staff} parts={parts} invoices={invoices} serviceCategories={serviceCategories} creditByCustomer={creditByCustomer} reminderNotes={reminderNotes} newJob={newJob} />;
}
