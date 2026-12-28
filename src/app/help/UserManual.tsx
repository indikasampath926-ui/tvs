// MotoCare Pro user manual, shown on /help (opened from the "?" icon in the top bar).
import type { ReactNode } from 'react';

const SECTIONS = [
  ['getting-started', 'Getting started'],
  ['dashboard', 'Dashboard'],
  ['reminders', 'Service Reminders'],
  ['customers', 'Customers and bikes'],
  ['job-cards', 'Job cards'],
  ['billing', 'Billing and credit'],
  ['quotations', 'Quotations and parts sales'],
  ['cashbook', 'Cash Ledger'],
  ['bank', 'Bank Ledger'],
  ['spare-parts', 'Spare parts and supplier bills'],
  ['payroll', 'Staff, payroll and reports'],
  ['settings', 'Settings'],
  ['privileges', 'Default privileges by role'],
  ['troubleshooting', 'Troubleshooting'],
] as const;

function Section({ id, children }: { id: (typeof SECTIONS)[number][0]; children: ReactNode }) {
  const title = SECTIONS.find(([k]) => k === id)![1];
  return (
    <section id={id} className="scroll-mt-4 space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}
const H3 = ({ children }: { children: ReactNode }) => <h3 className="pt-2 text-sm font-semibold text-slate-800">{children}</h3>;
const P = ({ children }: { children: ReactNode }) => <p className="text-sm leading-relaxed text-slate-600">{children}</p>;
const Steps = ({ items }: { items: ReactNode[] }) => (
  <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-slate-600">
    {items.map((x, i) => (
      <li key={i}>{x}</li>
    ))}
  </ol>
);
const Bullets = ({ items }: { items: ReactNode[] }) => (
  <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-600">
    {items.map((x, i) => (
      <li key={i}>{x}</li>
    ))}
  </ul>
);
function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-500 uppercase">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-3 py-2">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-slate-600">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={`px-3 py-2 align-top ${j === 0 ? 'font-medium text-slate-800' : ''}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const B = ({ children }: { children: ReactNode }) => <strong className="font-semibold text-slate-800">{children}</strong>;
const Note = ({ children }: { children: ReactNode }) => (
  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{children}</p>
);

export function UserManual() {
  return (
    <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[220px_1fr]">
      <nav className="h-fit rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:sticky lg:top-0">
        <p className="mb-2 text-xs font-semibold tracking-wider text-slate-400 uppercase">Contents</p>
        <ol className="space-y-1 text-sm">
          {SECTIONS.map(([id, title], i) => (
            <li key={id}>
              <a href={`#${id}`} className="block rounded-md px-2 py-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900">
                {i + 1}. {title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="min-w-0 space-y-6">
        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-5">
          <h2 className="text-xl font-semibold text-slate-900">MotoCare Pro — User Manual</h2>
          <p className="mt-1 text-sm text-slate-600">
            MotoCare Pro runs the workshop day to day: customers and bikes, job cards, invoices, credit, spare parts, supplier bills, cash, staff pay and
            reports. Each person signs in with their own username, and sees only the menus and buttons their privileges allow.
          </p>
        </div>

        <Section id="getting-started">
          <H3>Signing in</H3>
          <Steps
            items={[
              'Open the MotoCare Pro web address in a browser (phone, tablet or computer).',
              <>
                Type your <B>Username</B> and <B>Password</B> and press <B>Sign in</B>. The username is not case-sensitive.
              </>,
              'You stay signed in on that device for 7 days.',
            ]}
          />
          <P>A wrong username or password shows “Wrong username or password.” A disabled account cannot sign in. Ask the Admin to enable it.</P>
          <H3>Getting an account</H3>
          <P>
            Accounts are created only by an Admin, in <B>Settings → System Users</B>. If you don&apos;t have a username yet, ask your Admin to create one for
            you.
          </P>
          <Note>Any password can be used; it only cannot be left empty.</Note>
          <H3>Finding your way around</H3>
          <P>The menu on the left lists only the pages you may open:</P>
          <Table
            head={['Menu item', 'Used for']}
            rows={[
              ['Dashboard', "Today's work, money and alerts at a glance"],
              ['Service Reminders', 'Bikes due for service and follow-up calls'],
              ['Bike Registration', 'Customers and their bikes'],
              ['Job Cards', 'Repair jobs, parts, labour and invoicing'],
              ['Quotations & Estimates', 'Price estimates before work starts'],
              ['Parts Sales', 'Selling parts over the counter'],
              ['Bank Ledger', 'Bank accounts, cash deposits, other deposits and withdrawals'],
              ['Cash Ledger', 'Cash in hand, expenses, supplier payments'],
              ['Credit Ledger', 'Invoices and customers who still owe money'],
              ['Spare Parts Stock', 'Stock and supplier bills'],
              ['Staff & Payroll', 'Staff, attendance and monthly salary'],
              ['Reports', 'Sales, profit and other summaries'],
              ['Settings', 'Users, privileges and lists used across the system'],
            ]}
          />
          <P>
            If you open a page you are not allowed to see, the system shows a <B>No access</B> page. Buttons you lack privileges for (for example <B>Delete</B>)
            are hidden. The <B>?</B> icon at the top right opens this manual at any time.
          </P>
          <P>
            A small <B>ⓘ</B> icon next to a heading, field or column holds its explanation (what it does, where the money goes). Point at it to read it, or
            click it to keep it open; click again, press Esc or click elsewhere to close it.
          </P>
          <H3>Signing out</H3>
          <P>
            Your name, role and username show at the bottom of the menu. Press the <B>sign-out</B> icon next to them. Always sign out on a shared computer.
          </P>
        </Section>

        <Section id="dashboard">
          <P>
            The Dashboard is the first page after sign-in. It shows four figures: <B>Active Job Cards</B>, <B>Collected Revenue</B>,{' '}
            <B>Unpaid Credit Balance</B> and <B>Low Stock Alerts</B>. Below them it lists today&apos;s jobs. The parts that need reordering are listed in Spare Parts (tick{' '}
            <B>Low stock only</B>).
          </P>
        </Section>

        <Section id="reminders">
          <P>
            Service Reminders lists bikes that are due for their next service, so you can call the customer in time. Use the tabs to filter:{' '}
            <B>Due &amp; Overdue</B>, <B>Upcoming</B>, <B>Done</B> and <B>All</B>. Search by plate, customer or phone. The bell icon at the top right shows how
            many reminders are due.
          </P>
          <H3>Adding a reminder</H3>
          <Steps
            items={[
              <>
                Press <B>Add Service Reminder</B>.
              </>,
              <>
                Pick the bike in <B>Select bike number</B>. If the bike is new, press <B>+ New Bike</B> to register it first.
              </>,
              'Choose the service date and the service types (for example Full Service, Oil Change), then save.',
            ]}
          />
          <P>Reminders are also created automatically when you register a bike or finish an invoice with a next-service date.</P>
          <H3>Working a reminder</H3>
          <Table
            head={['Button', 'What it does']}
            rows={[
              ['Service date', 'Change the date (for example when the customer asks to come later)'],
              ['Edit details / + Add details', 'Note the result of a call, e.g. “Called customer — coming on Friday”'],
              ['Share', 'Send the reminder message by WhatsApp, SMS, Viber or any app on the device. On a computer the message is copied so you can paste it'],
              ['Job Card', 'Open a job card for this bike straight away'],
              ['Done / Reopen', 'Mark the reminder finished, or bring it back'],
              ['Delete', 'Remove the reminder after confirming'],
            ]}
          />
          <P>The shared message includes the garage name, the customer&apos;s name, the bike plate and model, the service date and the note.</P>
          <P>
            Opening a job card for a bike automatically marks its pending reminder <B>Done</B>.
          </P>
        </Section>

        <Section id="customers">
          <P>
            <B>Bike Registration</B> holds every customer and their motorcycles. Search by name, phone, NIC or plate (e.g. WP BAA-4821).
          </P>
          <H3>Registering a new customer and bike</H3>
          <Steps
            items={[
              <>
                Press <B>Register New Customer &amp; Motorcycle</B>.
              </>,
              'Fill in the customer: name, phone (e.g. 077 123 4567), and optionally NIC number and address.',
              'Fill in the bike: plate number, model, current mileage, and optionally model year, engine no and chassis / frame no.',
              <>
                Optionally set a <B>Service Reminder</B> date and service types.
              </>,
              'Save. The customer gets a code such as CUST-1001.',
            ]}
          />
          <P>
            Type the plate any way you like (“wpbaa4821” or “WP BAA 4821”). The system stores it in one standard format, WP BAA-4821, and refuses a plate that
            is already registered. For a bike with no number plate yet, leave the plate empty and fill <B>Unregistered No.</B> with the number you use for it
            (for example the chassis number). Until the plate arrives the bike shows as “UNREG …”. When it arrives, edit the bike and type the plate: the
            Unregistered No. stays on the bike and can still be searched.
          </P>
          <H3>Adding, editing and deleting</H3>
          <Bullets
            items={[
              <>
                <B>Add a bike</B> to an existing customer from their card.
              </>,
              <>
                <B>Edit</B> a customer&apos;s details or a bike&apos;s plate, model, mileage and year with the pencil buttons.
              </>,
              <>
                <B>Delete</B> a bike or customer with the bin button. The system asks you to confirm first.
              </>,
            ]}
          />
          <Note>
            A bike or customer that already has job cards, invoices or quotations cannot be deleted: their history must be kept. Deleting a bike also deletes
            its reminders. Deleting a customer deletes all of their bikes.
          </Note>
          <P>
            <B>Create Job Card</B> on a bike opens a new job for it directly.
          </P>
        </Section>

        <Section id="job-cards">
          <P>A job card records one visit: the bike, the work asked for, the parts and labour used, and the progress. Job numbers look like JOB-2026-0001.</P>
          <H3>Opening a job card</H3>
          <Steps
            items={[
              <>
                In <B>Job Cards</B>, press the new job card button.
              </>,
              'Pick an existing customer and bike, or enter a new walk-in customer and bike on the spot.',
              <>
                Enter the <B>Odometer Reading (km)</B>. The bike&apos;s mileage is updated.
              </>,
              'Tick the service types (Full Service, Oil Change, Brake Service…) and add notes such as noises, oil leaks or customer requests.',
              <>
                Save. The job starts as <B>Pending</B>.
              </>,
            ]}
          />
          <H3>Adding parts and labour</H3>
          <P>Click the job row to open its details.</P>
          <Bullets
            items={[
              <>
                <B>Parts:</B> search by part name or item no., set the quantity and add. The part&apos;s selling price is used. A warranty period that came
                in with the part (e.g. from an Excel import) is printed on the invoice under the part.
              </>,
              <>
                <B>Emp. No.:</B> the first column of the items table. Type the Employee No. of the staff member who handled a part; their name shows below the
                box (red <B>No such employee</B> if the number is wrong). The labour line shows the Employee Nos. of the mechanics sharing the labour.
              </>,
              <>
                <B>Labour:</B> type the <B>Total Labour Charge</B>, pick a mechanic, type their share in <B>%</B> (or tick <B>Rs.</B> to type an amount in LKR
                instead) and press <B>Add</B>. Repeat for each mechanic; any % not given stays on the bill as labour.
              </>,
              <>
                Remove a wrong line with the <B>Remove item</B> button.
              </>,
              <>
                Assign the job to a mechanic with the <B>Mechanic</B> selector.
              </>,
            ]}
          />
          <P>Stock is taken out of Spare Parts when the job is invoiced, not when parts are added.</P>
          <H3>Job status</H3>
          <P>Change the status from the list as the work moves on:</P>
          <Steps
            items={[
              <>
                <B>Pending</B> — waiting to start
              </>,
              <>
                <B>In Progress</B> — being worked on
              </>,
              <>
                <B>Waiting for Parts</B> — paused for a part
              </>,
              <>
                <B>Warranty</B> — the fault is covered by warranty. Choosing it opens a <B>warranty claim</B> (see “Warranty Claims” below)
              </>,
              <>
                <B>Ready for Pickup</B> — work finished, customer not yet collected
              </>,
              <>
                <B>Completed</B> — invoiced and handed over (set automatically when you generate the invoice). Only an <B>Admin</B> can choose Completed by
                hand, or change a Completed job to another status
              </>,
            ]}
          />
          <Note>
            A Completed job that has an invoice is locked. To add or change items later, change its status back to In Progress (see “Changing an invoice after
            it is issued” under Billing). On a locked job you can still change the <B>next service reminder</B> (services, date, next service km) and the{' '}
            <B>Employee No.</B> on each part: press the pencil, make the changes and press <B>Save Changes</B>. Untick the reminder to remove it.
          </Note>
          <H3>Editing and deleting a job card</H3>
          <Bullets
            items={[
              <>
                <B>Edit</B> changes the odometer, service types and notes. It is not available while the job is invoiced and Completed.
              </>,
              <>
                <B>Delete</B> removes the job card and its items after you confirm. A job card that has been invoiced cannot be deleted.
              </>,
            ]}
          />
        </Section>

        <Section id="billing">
          <H3>Generating an invoice</H3>
          <Steps
            items={[
              <>
                Open the job&apos;s details and press <B>Generate Invoice</B>.
              </>,
              <>
                Check the parts and labour lines. You can still adjust them here. A part line can have its own <B>Discount</B> in rupees, or tick its <B>%</B>{' '}
                box to enter a percentage of that line (it follows the line if you change the qty or price).
              </>,
              <>
                Enter any <B>Bill Discount</B> in rupees, or tick <B>%</B> to enter it as a percentage of the subtotal. The <B>Net Total</B> updates.
              </>,
              <>
                Enter how the customer pays. You can split one bill across <B>Cash</B>, <B>Card</B> and <B>Bank Transfer</B>. For a bank transfer pick the bank
                it was paid <B>into</B> (required once you have banks in the Bank Ledger); for a card payment you can pick the bank it settles into.
              </>,
              <>
                Optionally set <B>Next Service (km)</B> and a reminder date for the next visit.
              </>,
              <>
                Confirm. The invoice is numbered (INV-…), stock is deducted, and the job becomes <B>Completed</B>. Print the bill from the screen that follows.
                Out-of-stock parts are greyed out in the part search and can't be billed, and a bill can't have more of a part than is in stock. Not ready to
                bill yet? Press <B>Save</B> instead: the items are kept on the job card and no invoice is issued.
              </>,
            ]}
          />
          <H3>Paying in full or on credit</H3>
          <P>If the customer pays less than the net total, the rest goes on credit with a due date 14 days ahead.</P>
          <Table
            head={['Invoice status', 'Meaning']}
            rows={[
              ['Paid', 'Nothing owed'],
              ['Partial Credit', 'Part paid, a balance is still owed'],
              ['Unpaid Credit', 'Nothing paid yet'],
            ]}
          />
          <P>Only the cash part of a payment goes into the Cash Ledger. Card and bank payments do not change cash in hand.</P>
          <H3>Bank payments and the Bank Ledger</H3>
          <P>
            A Card or Bank Transfer payment with a bank picked — at invoicing, on <B>Record Payment</B>, or when an invoice is updated — is also written to the{' '}
            <B>Bank Ledger</B> as a <B>Credit</B> (Deposit) in that bank: dated the day it was paid, with the invoice number, customer and method, and marked
            “payment on INV-…”. Each payment makes exactly one entry: saving or re-issuing the invoice again adds an entry only for new money taken.
          </P>
          <P>
            To undo a payment taken by mistake, open the invoice and press <B>Payments</B>, then <B>Reverse</B> on that payment (needs the Invoices Edit
            privilege). The amount goes back on the customer&apos;s credit and its Bank Ledger entry (or Cash Ledger line, for cash) is removed. Deleting the
            entry in the Bank Ledger does the same. To change a payment, reverse it and take it again.
          </P>
          <H3>Collecting a credit balance</H3>
          <Steps
            items={[
              <>
                Open <B>Credit Ledger</B>. It lists every invoice with its total bill, amount paid and credit balance. The <B>Unpaid Credit Balance</B> at the
                top is the total owed by all customers.
              </>,
              <>
                Press <B>Record Payment</B> on the invoice.
              </>,
              <>
                Enter the amount and method, then save. The status changes to <B>Paid</B> once the balance reaches zero.
              </>,
            ]}
          />
          <P>The system refuses a payment larger than the balance.</P>
          <H3>Changing an invoice after it is issued</H3>
          <P>Use this when a customer comes back on the same visit, or a line was missed.</P>
          <Steps
            items={[
              <>
                In <B>Job Cards</B>, an Admin changes the job&apos;s status from <B>Completed</B> to <B>In Progress</B> (only an Admin can change a
                Completed job).
              </>,
              <>
                Open the job. Add or remove parts and labour as normal. The <B>same invoice</B> and the stock update straight away; no new invoice is created.
              </>,
              <>
                When finished, press <B>Update Invoice</B>. The screen shows <B>Already paid</B> and <B>Balance to settle</B>.
              </>,
              <>
                Take any extra payment and confirm. The job returns to <B>Completed</B>.
              </>,
            ]}
          />
          <Note>The bill can never be reduced below what the customer has already paid.</Note>
          <P>
            Press <B>Print</B> on any invoice in the Credit Ledger to reprint it.
          </P>
        </Section>

        <Section id="quotations">
          <H3>Quotations &amp; Estimates</H3>
          <P>A quotation gives the customer a price before any work starts. It does not change stock or cash.</P>
          <Steps
            items={[
              <>
                Press <B>Create Repair Quotation</B>.
              </>,
              <>
                Enter who it is <B>Prepared For</B>: pick an existing customer and bike, or type a new customer name, phone and bike plate.
              </>,
              <>
                Add parts and labour, any <B>Discount (LKR)</B>, the <B>Valid For (days)</B> period and <B>Estimate Notes</B>.
              </>,
              <>
                Use <B>Print / Save PDF</B> to hand it over or send it as a PDF.
              </>,
            ]}
          />
          <P>
            Each quotation then shows one of three statuses: <B>Pending</B>, <B>Converted</B> or <B>Rejected</B>.
          </P>
          <Bullets
            items={[
              <>
                <B>→ Convert to Job Card</B> turns an accepted quotation into a job card with the same items. If the customer or bike is new, the system asks
                for their details and registers them. You can assign a mechanic at the same time.
              </>,
              <>
                <B>Reject</B> marks a declined quotation.
              </>,
              <>
                <B>Preview / Print</B> reprints it.
              </>,
            ]}
          />
          <H3>Parts Sales</H3>
          <P>Use Parts Sales to sell parts over the counter without a job card.</P>
          <Steps
            items={[
              <>
                Open Parts Sales. The <B>New Sale</B> form is already showing.
              </>,
              <>
                Start typing in <B>Customer Name</B>. Registered customers with that name, phone number, customer code or <B>ID (NIC) number</B> appear below; pick one to link the sale (and allow
                credit). A full ID number or customer code is listed first; press Enter (or just move on to the next box) to use that customer — the phone fills in and their code, ID No and address show under the box. If the customer is not listed, just type the name. Leave it empty for a walk-in. Credit is only allowed for a registered customer.
              </>,
              <>
                Add parts by tapping them in the product grid on the right (pick a <B>Category</B> to narrow it down), or type a name or SKU in the search box
                and press Enter (a barcode scanner works the same way). Tapping a part again adds one more; use <B>−</B> and <B>+</B> to change the quantity and
                the red <B>×</B> to remove a line. A part cannot be sold beyond its stock.
              </>,
              <>
                Give a line its own <B>Discount</B> if needed (rupees, or tick its <B>%</B> box for a percentage of that line). Enter any <B>Bill Discount</B>{' '}
                (tick <B>%</B> for a percentage) and the payment, and check the cashier at the top of the cart. Payment and <B>Complete Sale</B> are on the
                right, under the products.
              </>,
              <>
                Press <B>Complete Sale</B>. The receipt opens for printing and the form clears for the next customer.
              </>,
            ]}
          />
          <P>
            Earlier sales are in the <B>Sold Parts</B> tab, where you can search them, filter by date, part, paid or credit and cashier, and <B>Print</B> a
            receipt again. Stock is deducted immediately, and the cash part of the payment goes into the Cash Ledger.
          </P>
          <H3>Manage Bill</H3>
          <P>
            The <B>Manage Bill</B> tab lists every parts sale bill with its total, paid amount, balance and status; search by bill no., customer, phone,
            cashier or part, or filter by balance and dates. Click a bill to open it: its parts, totals and payments, and <B>Print</B>.
          </P>
          <Steps
            items={[
              <>
                <B>Edit Bill</B> (Parts Sales Edit privilege): change quantities, prices and discounts, remove parts or add new ones, the bill discount, the
                cashier and a walk-in&apos;s name / phone. The bill keeps its number. Stock moves by the difference only. Payments already taken stay; if
                the total goes up you can take the extra now (a walk-in bill must be paid in full; a registered customer&apos;s can go on credit). The total
                can&apos;t go below what was paid — reverse a payment first.
              </>,
              <>
                <B>Take Payment</B> (Invoices Add privilege): collect the balance in cash, card or bank, as in the Credit Ledger.
              </>,
              <>
                Reverse a payment (Invoices Edit privilege) with the arrow beside it: it goes back on credit and leaves the Cash Ledger or Bank Ledger.
              </>,
              <>
                <B>Cancel Bill</B> (Parts Sales Delete privilege): the parts go back into stock, every payment is reversed and the bill is removed.
              </>,
            ]}
          />
          <P>Staff edits and cancellations wait for an Admin&apos;s approval when Approvals are turned on for Parts Sales.</P>
          <P>
            For stock taking, choose <B>By part (qty)</B> in the dropdown after the date filter (instead of <B>By sale</B>). The same filters apply (pick{' '}
            <B>Today</B> for today&apos;s sales). Each part shows how many bills it was on, the quantity sold, its value and the stock on hand now. Press{' '}
            <B>Download PDF</B> for a printable sheet with a blank <B>Counted</B> column to write the shelf count in.
          </P>
        </Section>

        <Section id="cashbook">
          <P>
            The Cash Ledger shows the cash physically in the shop. It opens on today; next to the category filters, pick a <B>From</B> and <B>To</B> date (or a{' '}
            <B>Quick range</B> such as Last 7 days or This month) to see several days together. The arrows move to the previous or next day (or range). The list
            starts with the opening balance (cash in hand at the start of the From date), shows every <B>Cash In</B> and <B>Cash Out</B>, and ends with the
            closing balance at the end of the To date. New entries are added with the form on the left. <B>CSV</B>, <B>PDF</B> and <B>Print</B> (right of the
            filters) export the list as shown, with the dates and category filter you picked, plus the balances.
          </P>
          <H3>What changes cash in hand</H3>
          <Table
            head={['Goes up', 'Goes down']}
            rows={[
              ['Cash received on invoices, credit collections and parts sales', 'Cash expenses'],
              ['Cash In / Top-up entries', 'Cash paid to suppliers (cash bills and cash part payments)'],
              ['', 'Bank deposits and Cash Handover to the owner'],
            ]}
          />
          <P>Card, bank transfer and cheque payments never change cash in hand.</P>
          <H3>Adding an entry</H3>
          <Steps
            items={[
              <>
                Press <B>Add Cash Ledger Entry</B>.
              </>,
              <>
                Choose the <B>Category</B> and <B>Sub Category</B> (for example Expense → Electricity), the date, a description and the amount.
              </>,
              <>
                Choose whether it was paid in cash now, or is <B>due</B> later with a <B>Pay By (due date)</B>.
              </>,
              'Save.',
            ]}
          />
          <P>
            A due entry does not reduce cash until it is marked paid. Unpaid ones appear in the <B>Due Payments</B> tab. Change an entry&apos;s status there
            when it is paid.
          </P>
          <H3>Paying a supplier in cash</H3>
          <P>
            Pick the category <B>Supplier Payment (pay a supplier&apos;s bill)</B> (Purchases Edit privilege). Choose the <B>supplier</B> — each shows how
            many bills are open and how much is owed — then the <B>bill</B>, the date and the amount (it starts at the bill&apos;s balance and can&apos;t be
            more). The payment is saved on that bill, so it shows in the supplier&apos;s <B>Supplier Ledger</B>, and here as cash out. Supplier payment rows
            show the supplier&apos;s name: click it to open that supplier&apos;s sub-ledger. <B>By Supplier</B> lists the cash paid to each supplier in the
            period shown; click a supplier for their sub-ledger.
          </P>
          <H3>Handing over cash</H3>
          <P>
            At the end of the day press <B>Hand Over Cash to Owner</B>. The system records the full cash in hand as a handover, so cash in hand becomes Rs.
            0.00. It cannot be run twice when there is no cash left.
          </P>
        </Section>

        <Section id="bank">
          <P>
            <B>Bank Ledger</B> (after Parts Sales in the menu) works like the Cash Ledger, for the shop&apos;s bank accounts. Each bank is a box at the top with
            its balance; click a box to see only that bank (the <B>All banks</B> box shows them together).
          </P>
          <Steps
            items={[
              <>
                Press <B>+ Add Bank</B>: bank name, account no., branch and the <B>Opening Balance</B> already in the account. The pencil on a box edits it; the
                bin removes a bank that has no entries.
              </>,
              <>
                In <B>Add Bank Ledger Entry</B> (left) pick the bank, the type, the date and the amount, then save:
              </>,
            ]}
          />
          <Bullets
            items={[
              <>
                <B>Cash Deposit</B> (cash from the shop paid into the bank) is made from the <B>Cash Ledger</B>: pick the category{' '}
                <B>Bank Ledger (deposit cash to a bank)</B> and the bank. The Cash Ledger gets a <B>Bank Deposit</B> line (cash in hand goes down), the
                bank&apos;s balance goes up, and the deposit shows here as <B>Cash Deposit</B>. It may be more than the cash in hand — cash in hand then shows a
                negative balance (in red).
              </>,
              <>
                <B>Deposit</B>: other money into the bank (cheque, transfer…). If it is earnings, pick an <B>Income</B> category (e.g. Customer Payment); leave
                it blank for a transfer or a loan. <B>Withdrawal</B>: money taken out — pick an <B>Expense</B> category (e.g. Bank
                Charges) or an <B>Owner Drawings</B> category. The categories are set up in <B>Settings → Bank Categories</B>. The Cash Ledger is not changed.
                A withdrawal may be more than the balance: the form warns you, and the bank then shows a negative (overdrawn) balance in red. The same applies
                to salaries, allowances and supplier payments paid from a bank.
              </>,
              <>
                <B>Withdrawal → Allowances</B>: pay an employee&apos;s allowance from this bank — pick the employee and allowance type. It is linked to their payslip for the month of the payment date
                and deducted from that month&apos;s salary (see Staff &amp; Payroll → Allowances).
              </>,
              <>
                <B>Withdrawal → Salary Advance</B>: pay an employee an advance from this bank — pick the employee, the date and the amount. It is recorded
                on their payroll for the month of the date, taken off that month&apos;s salary, and listed under Staff &amp; Payroll → Advances &amp;
                Deductions.
              </>,
              <>
                <B>Withdrawal → Supplier Payment</B>: pay a supplier&apos;s bill from this bank (Purchases Edit privilege) — pick the supplier, the bill, the
                method (Bank Transfer or Cheque, with the cheque no.), the date and the amount (up to the bill&apos;s balance). It is saved on the bill and
                shows in the supplier&apos;s Supplier Ledger.
              </>,
              <>Deleting a cash deposit — here, or its line in the Cash Ledger — removes both, so the cash comes back.</>,
            ]}
          />
          <H3>Suppliers in the Bank Ledger</H3>
          <P>
            Every supplier payment row shows the supplier&apos;s name and the invoice it paid. Click the name to open the supplier&apos;s <B>sub-ledger</B>:
            what was billed, paid (from banks and in cash) and still owed, every payment with its date, bill, method and bank, and the bills still open.
            Switch between <B>Paid from banks</B>, <B>Paid in cash</B> and <B>All payments</B>. <B>By Supplier</B> (next to the filters) totals the
            payments to each supplier in the period shown; click one for their sub-ledger. <B>Open full Supplier Ledger</B> goes to Purchases → Supplier
            Ledger on that supplier.
          </P>
          <P>
            On the right, filter by bank, type or category and date range (arrows and <B>Quick range</B>), and export with <B>CSV</B>, <B>PDF</B> or{' '}
            <B>Print</B>. The table shows money into the bank under <B>Credit</B> and money out under <B>Debit</B>, and ends with the opening balance, the
            period&apos;s credit and debit totals and the closing balance. The page opens on <B>today</B>, so the <B>Opening Balance</B> is the balance at the
            start of today; when you pick another date range it changes to the balance at the start of the From date.
          </P>
          <P>
            The <B>Owner Drawings</B> figure shows the drawings for the period and bank(s) shown. Drawings are never counted as an expense, so they don&apos;t
            reduce net profit. The CSV / PDF export also lists <B>Income</B>, <B>Expenses</B> and <B>Net Profit</B> (income less expenses); cash deposits (the
            shop&apos;s own cash), drawings and entries without a category are left out of those.
          </P>
        </Section>

        <Section id="spare-parts">
          <H3>Parts list</H3>
          <P>
            <B>Spare Parts Stock</B> has three tabs: <B>Retail Stock</B> (the parts you sell), <B>Replacement Stock</B> (warranty parts, see below) and{' '}
            <B>Barcode Labels</B>. Retail Stock lists
            every part with its SKU, category, cost price, selling price and stock level. Parts at or below their minimum stock are
            flagged and also appear on the Dashboard.
          </P>
          <H3>Barcode labels</H3>
          <P>
            Every part can have a printed label with its <B>SKU as a barcode</B> (Code 128). Scanning the label with a barcode scanner adds the part — name,
            price and stock — in <B>New Sale</B>, <B>Manage Bill</B>, invoices, job cards and supplier bills, the same as typing its SKU and pressing Enter.
          </P>
          <Steps
            items={[
              <>
                In <B>Retail Stock</B> press the barcode button (▥) on a part, or tick several parts and press <B>Print labels</B>. You can also open the{' '}
                <B>Barcode Labels</B> tab and scan or search parts there.
              </>,
              <>
                Set how many <B>labels</B> each part needs (<B>Copies = stock</B> gives one per unit on the shelf), pick the <B>label size</B> — a label
                printer roll (50 × 25, 38 × 25 or 58 × 40 mm) or an A4 sticker sheet (21, 40 or 65 labels) — and choose whether the shop name, part name and
                price are printed. On a part-used sticker sheet, enter how many labels are already used so printing starts after them.
              </>,
              <>
                Press <B>Print</B>. In the print dialog choose the printer, set margins to <B>None</B> and scale to <B>100%</B>.
              </>,
              <>
                To check a label, scan it in the box at the top of Barcode Labels: the part&apos;s details show in green (or red if no part has that SKU).
              </>,
            ]}
          />
          <H3>Warranty Claims</H3>
          <P>
            When a fault is covered by warranty, change the job card&apos;s status to <B>Warranty</B>. A form opens with the job&apos;s <B>Bike No</B> already
            filled in: enter the <B>warranty no.</B>, supplier and fault, add the <B>replacement parts</B> to order and an optional first remark. Saving opens
            claim <B>WC-0001</B>, <B>WC-0002</B>…, orders the parts (status <B>On Order</B>) and moves the job to Warranty. A job can have one open claim at a
            time; its claim number shows under the status on the job card list.
          </P>
          <Steps
            items={[
              <>
                Open <B>Warranty Claims</B> in the menu (or click the claim number on the job card) and click a claim.
              </>,
              <>
                Record the lifecycle dates as they happen: <B>Send Date</B> (claim sent to the supplier / manufacturer → <B>Sent</B>), <B>Complete Date</B>{' '}
                (claim approved → <B>Completed</B>) and <B>Return Date</B> (closed and returned → <B>Returned</B>). Tick <B>Claim rejected</B> if it was
                refused. Dates can&apos;t be in the future or earlier than the date before them.
              </>,
              <>
                When a part arrives press <B>Receive</B>. It goes straight into <B>Replacement Stock</B> (below), never into Retail Stock. Use{' '}
                <B>Order more replacement parts</B> to add parts to an open claim.
              </>,
              <>
                When you <B>Generate Invoice</B> for the job, the received parts for that job&apos;s claim are already in the item list as violet{' '}
                <B>Warranty Replacement</B> lines at <B>Rs 0.00</B>. Scan or search to add another one. When you confirm, they are taken out of
                Replacement Stock (status <B>Fitted</B>, linked to the invoice) and print on the bill at Rs 0.00. Remove a line (🗑) when updating a
                reopened invoice to put that part back in stock.
              </>,
              <>
                The part search on the invoice looks in <B>Retail Stock and Replacement Stock together</B> — the bike&apos;s reserved warranty parts are
                listed first in violet at Rs 0.00. When you scan (or type the SKU and press Enter) an item that is in <B>both</B> pools, it is taken from
                Replacement Stock automatically if the job is a warranty job (status Warranty or an open claim); otherwise you are asked which pool to
                use. Clicking a row in the list always uses that row&apos;s pool.
              </>,
              <>
                Log every step of the resolution under <B>Remarks</B> — each remark keeps who added it and when.
              </>,
            ]}
          />
          <P>
            Editing or deleting a claim follows the Job Cards approval setting. Deleting a claim cancels its parts still on order (received parts stay in
            Replacement Stock) and moves a job still in Warranty back to In Progress. A job card with a claim can&apos;t be deleted.
          </P>
          <H3>Replacement Stock</H3>
          <P>
            Parts received from the supplier or manufacturer for a bike&apos;s <B>warranty claim</B> are kept apart from retail stock. They are never sold, never
            appear on job cards, invoices or Parts Sales, and are not counted or listed in Retail Stock. Parts ordered by a claim show here as <B>On Order</B>{' '}
            until you press <B>Receive</B>.
          </P>
          <Steps
            items={[
              <>
                To log a part that arrived without a claim, open <B>Spare Parts Stock → Replacement Stock</B> and press <B>Receive Warranty Part</B>.
              </>,
              <>
                Pick the <B>bike</B> of the claim (required) and, if there is one, its <B>job card</B>. Pick a catalog part or type the Part No. and name, then
                the quantity, claim number, supplier, fault and received date. It is saved as <B>WR-0001</B>, <B>WR-0002</B>… with status <B>In Stock</B>.
              </>,
              <>
                When the part goes on the bike press <B>Fit</B> (date, and optionally the job card — only that bike&apos;s job cards can be chosen). Fitting is
                free of charge and changes no stock. Press <B>Return</B> if it goes back to the supplier. The undo button puts it back In Stock. A part fitted on an
                invoice shows <B>on INV-…</B> and is changed from that invoice instead.
              </>,
            ]}
          />
          <P>
            Every warranty part also shows on the customer&apos;s page (<B>Bike Registration</B> → the customer) under <B>Warranty Replacement Parts</B>. A bike
            or customer with warranty parts can&apos;t be deleted until those are deleted. Edits and deletes follow the Spare Parts approval setting.
          </P>
          <Bullets
            items={[
              <>
                <B>Add</B> a part with its name, category, prices and minimum stock.
              </>,
              <>
                <B>Edit part</B> changes its details and prices.
              </>,
              <>
                <B>Delete</B> (the red bin next to Edit) removes a part after you confirm. Past invoices, job cards, quotations and supplier bills
                keep their lines. A part that is on a job card still open can&apos;t be deleted — remove it from the job (or finish the job) first.
              </>,
              <>
                <B>Delete several parts:</B> tick the box at the start of each row (the box in the header ticks every part on the page; then{' '}
                <B>Select all … matching parts</B> ticks every part in the current search) and press <B>Delete selected</B>. One confirmation lists
                what will go. Parts on an open job card are kept and named in the message; the rest are deleted.
              </>,
              <>
                <B>Import Spare Parts from CSV / Excel</B> adds or updates many parts at once — up to 50,000 rows per file, sent in batches of 2,000. The
                file can have any columns: after choosing it, match each column to a field (or Ignore). Only <B>SKU</B> is required, and only the
                matched columns change — a file of SKU + Selling Price updates prices only, SKU + Stock Qty stock only; an empty cell leaves that
                value as it is. SKUs that are not in inventory are listed under <B>New Items</B>: tick the ones to add (or untick / remove them, one by one or all at once) — fields the file doesn&apos;t have get fixed defaults, shown in blue (category Other, selling and cost price Rs. 0, stock 0, min stock 5 — set the prices later in Spare Parts or edit the row first); a row with no Part Name must be edited first. Rows with problems are skipped, never blocking the rest, and <B>Review and confirm</B> shows everything before it is saved. If a
                batch fails, the batches before it stay imported and the message says which rows to import again. The export button downloads the
                current list in the same columns. The list shows 500 parts per page; change <B>Rows per page</B> (100, 500, 1,000 or All) at the bottom.
              </>,
              <>
                <B>Price list update</B> (the first choice in the import screen) reads only two columns from the Excel / CSV file: the{' '}
                <B>Part Number</B>, matched to the SKU, and the <B>New Price</B> (e.g. NEW MRP — chosen over OLD MRP), which becomes the selling
                price. Title lines above the column names (company name, &quot;price list as at …&quot;) are skipped. The file is checked against Spare Parts
                and split into three lists: <B>Matched</B> (current price, new price and the change — only the selling price is updated),{' '}
                <B>Not in Inventory</B> (skip them, or tick them and add them as new parts: name from the Description column, selling price = the new
                price, and the category, cost price as a % of the new price, opening stock and min stock you choose) and <B>Problems</B> (rows that
                can&apos;t be read — skipped, they never stop the rest). <B>Review and confirm</B> shows everything that will happen; nothing is saved
                until <B>Confirm and apply</B>. <B>Full import</B> is for other columns.
              </>,
              <>
                <B>Fixing rows before importing:</B> every row in the preview (Full import, and the Matched / Not in Inventory / Problems lists) has
                an <B>Edit</B> button (change the row&apos;s values, e.g. a mistyped part number or price, then <B>Apply</B> — the row is checked
                again) and a red bin that takes the row out of this import. Only the import list changes — not the file and not your inventory.{' '}
                <B>Restore removed rows</B> and <B>Undo edits</B> put everything back.
              </>,
              <>
                <B>Price list updates</B> lists every import, newest first: the file, who imported it and when, how many parts were added and updated,
                and which columns were used.
              </>,
            ]}
          />
          <H3>Entering a supplier bill</H3>
          <Steps
            items={[
              <>
                Open <B>Purchases</B> in the menu and press <B>Add Supplier Invoice</B>.
              </>,
              <>
                Pick the supplier (or <B>Add a new supplier</B>), the invoice no and bill date.
              </>,
              'Add each line: part, Unit Price (the supplier\'s selling price), Profit Margin (tick % for a percentage of the unit price — the default — or untick for rupees), and quantity. The Unit Cost is worked out: unit price − margin (e.g. Rs. 1,000 at 20% = Rs. 800). You can still type the Unit Cost — the margin then changes to match. Press the + icon beside the part search to create an item that is not in Spare Parts yet.',
              <>
                Choose how it is paid: <B>Cash</B>, <B>Credit</B> (with a pay-by date) or <B>Cheque</B>.
              </>,
              "Save. The quantities are added to stock, each part's cost price becomes the Unit Cost, and its selling price becomes the Unit Price.",
            ]}
          />
          <P>
            A <B>cash</B> bill is paid on its bill date and reduces cash in hand that day. A <B>credit</B> or <B>cheque</B> bill starts unpaid.
          </P>
          <P>
            To correct a bill, use the pencil (<B>Edit</B>) in its row: the old quantities come out of stock and the new ones go in. Payments already made are
            kept, so the new total cannot be less than what was paid. The bin (<B>Delete</B>) removes a bill entered by mistake, takes its parts out of stock
            and removes its payments. Neither works if parts from the bill were already sold and the stock would go below zero.
          </P>
          <H3>Credit Payments and Paid Payments</H3>
          <P>
            The <B>Credit Payments</B> tab shows only credit invoices with money still owed to the supplier, with the total owed and how much of it is past the
            Pay By date (marked <B>overdue</B>). Press <B>Pay</B> on a line to pay it in full or in part. The <B>Paid Payments</B> tab shows every invoice that
            is fully settled — cash invoices, and credit or cheque invoices paid in full — with their total. The search box works on every tab.
          </P>
          <H3>Upcoming cheques</H3>
          <P>
            The <B>Upcoming Cheques</B> tab lists the cheques given to suppliers that are still to clear, one row each: <B>Bill Date</B>, supplier and invoice,
            cheque no. and bank with the date written on the cheque (and how many days away it is), the amount and the <B>Status</B>, earliest cheque date first.
            Cheque bills count by their total; cheques used to pay a credit bill count by the payment. The top shows what falls due in the next 7 days, the next
            30 days and in all. Each cheque has a <B>Status</B>: <B>Pending</B> until it clears at the bank, then set it to <B>Paid</B>. For a cheque bill,
            choosing Paid asks for the bank and the date it cleared, then records the bill&apos;s balance as a Cheque payment (the supplier&apos;s balance
            goes down in the <B>Supplier Ledger</B> and the bill becomes Paid) and withdraws it from that bank in the <B>Bank Ledger</B>. A cheque paid on a
            credit bill was already paid and withdrawn when it was given. Setting a cheque back to Pending removes its automatic payment and bank
            withdrawal again. A cheque marked <B>Paid</B> leaves the list straight away; tick <B>Show paid cheques</B> to see them (and set one back to
            Pending if it was marked by mistake). The totals count only Pending cheques, and a Pending cheque whose date has passed shows <B>date passed</B> in red.
          </P>
          <H3>Supplier Ledger</H3>
          <P>
            The <B>Supplier Ledger</B> tab lists every supplier with their purchases, payments, <B>balance due</B>, pending settlements and warranty parts
            out / in. Click a supplier (or pick one) to open their statement: every <B>Purchase</B> (credit — what you owe), <B>Payment</B> (debit),{' '}
            <B>Warranty Sent</B> (a claim sent to the supplier — faulty parts out), <B>Warranty Returned</B> (a replacement part sent back — out) and{' '}
            <B>Warranty Received</B> (a replacement part in), oldest first with the running balance. Click an <B>Invoice No.</B> to see that bill's line items (Part No., name, qty, unit cost, discount, line total), its totals and payments. Warranty rows are free of charge: they show the
            quantity and the value at catalog cost but never change the balance. Set <B>From</B> / <B>To</B> for a period (older entries become the
            opening balance), show only money or only warranty rows, and export to <B>Excel</B>. <B>Pending Settlements</B> lists credit still owed (and
            overdue), cheques not cleared yet and warranty replacement parts still on order.
          </P>
          <H3>Paying a supplier</H3>
          <P>
            Press <B>Pay</B> on the bill in <B>Purchases</B>.
          </P>
          <Steps
            items={[
              'Enter the amount. You can pay the whole balance or only part of it.',
              'Pick the date (today or earlier, never a future date).',
              <>
                Pick the method: <B>Cash</B>, <B>Bank Transfer</B> or <B>Cheque</B> (a cheque number is required). For Bank Transfer or Cheque, pick the
                bank it is <B>Paid From</B>.
              </>,
              'Add a note if needed and save.',
            ]}
          />
          <Table
            head={['Badge', 'Meaning']}
            rows={[
              ['Unpaid', 'Nothing paid yet'],
              ['Part paid', 'Some paid, a balance remains'],
              ['Paid', 'Fully settled'],
            ]}
          />
          <P>
            Only <B>cash</B> payments reduce cash in hand in the Cash Ledger, on the payment date. A <B>Bank Transfer</B> or <B>Cheque</B> payment is recorded
            in the <B>Bank Ledger</B> as a <B>Withdrawal</B> from the chosen bank on the payment date, under the <B>Supplier Payment</B> category — the bank
            may go negative (overdrawn) if it does not hold enough. The payment history link shows every payment on the bill (with the bank). A wrong payment can be removed
            there, and the balance and cash — or the bank withdrawal — go back; deleting that withdrawal in the Bank Ledger removes the payment from the bill
            too, and deleting the bill removes its withdrawals. Payments on cash bills cannot be removed. The system refuses a payment larger than the
            balance.
          </P>
          <P>
            A <B>Cheque</B> can be given a <B>future Payment Date</B> (a post-dated cheque); cash and bank transfers cannot. The bill&apos;s balance goes
            down at once, and the bank withdrawal is dated on the cheque date: until then the bank&apos;s balance in the Bank Ledger is not reduced, and
            the bank box shows the amount as <B>post-dated cheques</B>. The cheque is listed in <B>Upcoming Cheques</B> and can be marked Paid on or after
            its date.
          </P>
        </Section>

        <Section id="payroll">
          <H3>Attendance</H3>
          <P>
            Open <B>Staff &amp; Payroll → Attendance</B>. For each day, mark every staff member <B>Present</B>, <B>Half Day</B>, <B>Absent</B> or <B>Leave</B>.
            Use the day arrows to fill in earlier days. <B>Days Worked</B> for the month is counted from these marks.
          </P>
          <P>
            Below the marking table, the <B>Attendance Chart</B> shows the same colours: one bar for the selected day (it changes as you mark, before you
            save) and, for the month, a row per employee with one cell per day (numbered 1, 2, 3 … along the top) coloured by that day&apos;s saved mark. The
            selected day is outlined. Hover a bar or a row to see its numbers; the Monthly Summary table lists them all.
          </P>
          <H3>Monthly payroll</H3>
          <Steps
            items={[
              <>
                Add staff with <B>Add New Workshop Staff / Mechanic</B>: Employee No. (optional, each number used once), name, phone, <B>Pay Basis</B> and salary, and overtime
                hourly rate. Choose <B>Monthly Salary</B> (a fixed amount each month) or <B>Daily Salary</B> (a rate per day worked) — the salary box changes to match. A daily-paid person&apos;s basic pay is the daily rate × the <B>Working Days</B> on the payslip (counted from Attendance, Half Day = ½; type a different number to change it). The Employee No. shows in the first column of the payroll table; to set or change it later, open <B>Adjust / Payslip</B> and press{' '}
                <B>Save No.</B> An Employee No. is never given out twice: once a number has been used, nobody else can have it, even after that person resigns
                or their number is changed.
              </>,
              <>
                When someone leaves, open <B>Adjust / Payslip</B> and press <B>Mark as Resigned</B>. They are removed from payroll and the mechanic lists, but
                their records and Employee No. are kept. If they join again later, add them as new staff with a <B>new</B> Employee No.
              </>,
              <>
                Open the <B>Payroll</B> tab and pick the month.
              </>,
              <>
                Press <B>Adjust / Payslip</B> on a staff member and record any salary advances given during the month. Working days come from attendance, and
                each allowance assigned to this person in the <B>Allowances</B> tab is paid at its rate.
              </>,
              <>
                Check the <B>Net Payable</B> and press <B>Print Payslip</B>. Under <B>Paid by</B> choose <B>Cash</B> or <B>Bank</B> (and the bank), then press{' '}
                <B>Mark Salary as Paid</B> and confirm. Cash shows in the <B>Cash Ledger</B> as a Salary Payment (cash in hand goes down). Bank is recorded in
                the <B>Bank Ledger</B> as a withdrawal from that bank, category <B>Salaries</B> (an expense) — cash in hand is not changed; it can&apos;t be
                more than the bank&apos;s balance. Deleting that Bank Ledger entry (Payroll Edit privilege) marks the salary unpaid again.
              </>,
            ]}
          />
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-center font-mono text-sm text-slate-700">
            Net Payable = Base salary + (OT hours × OT rate) + Allowances + Bonus + Labour earned − Advances − Deductions − Allowances paid separately
          </p>
          <P>
            <B>Salary advances:</B> under <B>Salary Advances</B> on the payslip, enter the date and amount and choose <B>Paid from</B>: the{' '}
            <B>Cash Ledger</B> (shown there as a Salary Advance — cash in hand goes down) or the <B>Bank Ledger</B> (pick the bank — recorded as a withdrawal,
            category <B>Salary Advance</B>; cash in hand is not changed). Either way the advance is deducted from that month&apos;s salary, and the list
            shows where each one was paid from. Deleting an advance — here, or its Bank Ledger withdrawal (Payroll Delete privilege) — removes both. Once
            the month&apos;s salary is paid, its advances are locked. The balance may go negative if the cash or the bank does not hold enough.
          </P>
          <P>
            An advance can also be paid straight from the ledgers: in the <B>Cash Ledger</B> pick the category <B>Salary Advance (pay an employee)</B>,
            or in the <B>Bank Ledger</B> a <B>Withdrawal</B> with the category <B>Salary Advance (pay an employee)</B>. Choose the employee, the date
            and the amount — it goes out of that ledger at once and is taken off the employee&apos;s salary for the month of the date. Employees whose
            salary for that month is already paid cannot be picked.
          </P>
          <H3>Advances &amp; Deductions tab</H3>
          <P>
            <B>Staff &amp; Payroll → Advances &amp; Deductions</B> shows a month&apos;s advances and deductions for all employees side by side, and lets you
            add them without opening each payslip (Payroll Add privilege; deleting needs Payroll Delete).
          </P>
          <Steps
            items={[
              <>
                <B>Salary Advances:</B> pick the employee, date, amount and <B>Paid from</B> — <B>Cash Ledger</B> or <B>Bank Ledger</B> (pick the bank) —
                then <B>Pay Advance</B>. The money goes out of that ledger straight away and the advance is taken off the month&apos;s salary.
              </>,
              <>
                <B>Deductions:</B> pick the employee, date, amount and a reason (e.g. a damaged part or a loan recovery), then <B>Add Deduction</B>. A
                deduction only reduces the net pay — no money is paid out, so neither ledger changes.
              </>,
              <>
                The summary at the bottom shows what comes off each employee&apos;s salary. Once a salary is paid, that employee&apos;s advances and
                deductions for the month are locked. Deductions also appear in the payroll table and as <B>Less: Deductions</B> on the payslip.
              </>,
              <>
                Above the lists, filter by employee, by advances or deductions only, or by where an advance was paid from, and sort by date, amount or
                employee. <B>Excel</B> and <B>PDF</B> download the report for the month, with each employee&apos;s total, as it is filtered and sorted.
              </>,
            ]}
          />
          <H3>Allowances tab</H3>
          <P>
            In <B>Staff &amp; Payroll → Allowances</B> (Payroll Edit privilege) add allowance types such as Food or Fuel, each with a default rate: a{' '}
            <B>fixed amount</B> per month, a <B>% of basic salary</B>, or an amount <B>per working day</B>. A per-working-day allowance is the rate × the
            days the employee worked that month in <B>Attendance</B> — Present counts 1, Half Day ½, and Absent, Leave or unmarked days add nothing — so it
            grows as attendance is marked (e.g. Rs. 300 × 21.5 days = Rs. 6,450). Then press the <B>Employees</B> link on the type and tick the employees who get it —
            leave the rate empty for the default, or type that person&apos;s own rate. Only assigned employees get an allowance; it shows in the{' '}
            <B>Allowances</B> column of the Payroll tab and on their payslip. Changing a rate changes unpaid payslips only — a paid payslip keeps the amounts
            paid. <B>Stop</B> an allowance to take it off unpaid payslips; one that was paid can&apos;t be deleted.
          </P>
          <P>
            <B>Manual / Discretionary</B> allowances are for ad-hoc payments (a one-off bonus, a festival gift, travel for a job). They have no rate and
            nothing builds up during the month: tick the employees who can be paid it, then press <B>Pay</B> and type the amount each time you pay it (any
            amount, also from the Cash or Bank Ledger). What is paid is shown on that month&apos;s payslip and deducted from the salary, so it is not paid twice.
          </P>
          <P>
            <B>Paying an allowance on its own:</B> pick the month, press <B>Pay</B> on the employee&apos;s allowance, enter the date and amount (up to what is
            still due) and choose <B>Cash</B> or <B>Bank</B>. Cash is recorded in the <B>Cash Ledger</B> and Bank as a <B>Bank Ledger</B> withdrawal from that
            bank — both under the <B>Allowances</B> category. The amount is deducted from that month&apos;s salary (<B>Less: Allowances paid separately</B> on
            the payslip), so it is never paid twice. Deleting the payment — on the Allowances tab, or its Cash Ledger / Bank Ledger entry (Payroll Delete
            privilege) — removes both. Once the month&apos;s salary is paid, its allowance payments are locked.
          </P>
          <P>
            <B>Custom amounts (Admin only):</B> an Admin may type any amount when paying an allowance — more than is still due, or before any days are
            worked. The allowance on the payslip goes up to what was paid, and it is still deducted as paid separately, so the net pay stays right. Other
            users can pay up to what is still due.
          </P>
          <P>
            The same payment can be made from the ledgers (Payroll Add privilege): in the <B>Cash Ledger</B> pick the category{' '}
            <B>Staff Allowance (pay an employee)</B>, or in the <B>Bank Ledger</B> a <B>Withdrawal</B> with the category <B>Allowances (pay an employee)</B>. Choose the employee, the
            allowance type (each shows what is still due), then the date and amount — paid in cash from the Cash Ledger, or from the chosen bank in the Bank Ledger. It is linked to that
            employee&apos;s payslip exactly as above. An Allowances entry can&apos;t be saved without an employee, so every allowance paid
            is tied to an employee and taken off their salary.
          </P>
          <P>
            <B>Labour Earned</B> is the labour charged to that mechanic on invoices issued in the month. It is added automatically. A paid salary shows{' '}
            <B>Salary Paid</B> with the date.
          </P>
          <H3>Parts incentive</H3>
          <P>
            Open <B>Staff &amp; Payroll → Incentive</B> and pick the month. Each employee&apos;s row counts the spare parts on invoices where their
            Employee No. was typed in the <B>Emp. No.</B> column: <B>Parts Qty</B>, <B>Parts Revenue</B> (after line discounts) and <B>Net Income</B> (revenue −
            the parts&apos; cost price). On <B>Parts Sales</B> (counter sales) every part automatically counts for the selected <B>Cashier</B> — the staff
            member with the same name in Staff &amp; Payroll.
          </P>
          <Bullets
            items={[
              <>
                Tick <B>%</B> and type a percentage to give that % of the Net Income, or tick <B>Rs.</B> and type a fixed amount. It saves when you leave the
                box (or press Enter); untick to clear. The <B>Incentive</B> column shows the result.
              </>,
              <>
                <B>Parts Details → View</B> lists every part sold: date, invoice, customer, part, qty, price, discount, amount, cost and net income. Click an
                invoice number to open that invoice. In the <B>Action</B> column, the pencil moves a part to another employee (type their Employee No. and press
                ✓), and the bin removes the employee from that part so it no longer counts for their incentive.
              </>,
              <>The parts incentive is shown here for the month; it is not added to the payslip automatically.</>,
            ]}
          />
          <H3>Labour charges incentive</H3>
          <P>
            Below the parts table, <B>Labour Charges Incentive</B> lists each mechanic (workshop designations, plus anyone else with labour that month) with
            the <B>Jobs</B> and the <B>Labour Charges</B> credited to them: labour lines on invoices issued in the month, and on job cards opened in the month
            that are not invoiced yet. A labour line with no mechanic chosen counts for the job card&apos;s mechanic — the same charges as{' '}
            <B>Labour Earned</B> in Payroll.
          </P>
          <Bullets
            items={[
              <>
                Tick <B>%</B> for a percentage of the labour charges, or <B>Rs.</B> for a fixed amount, as in the parts table. The <B>Incentive</B> column and
                the totals row show the result.
              </>,
              <>
                <B>Labour Details → View</B> lists every labour line: date, job card, invoice (click to open it, or <B>Not invoiced yet</B>), customer and
                bike, labour, qty, price, discount and amount.
              </>,
              <>
                An entry here <B>replaces Labour Earned</B> in Payroll for that mechanic and month: a Rs. amount is used as is, a % is that share of the
                labour charges. The payroll table marks it <B>Manual</B> and shows the system figure under it. With no entry (both boxes empty), Payroll keeps
                the labour charges. Once that month&apos;s salary is paid, the entry is locked.
              </>,
            ]}
          />
          <H3>Reports</H3>
          <P>
            Pick a period at the top: <B>Today</B>, <B>Last 7 days</B>, <B>This month</B> or <B>Last month</B>. Then choose a report:
          </P>
          <Table
            head={['Report', 'Shows']}
            rows={[
              ['Sales & Income', 'Bills, totals and money received by method, day by day'],
              ['Parts Sold', 'Parts sold and their value'],
              ['Labour', 'Labour charged, by mechanic'],
              ['Supplier Purchases', 'Supplier bills for the period'],
              ['Cash Ledger', 'Cash entries grouped by category'],
            ]}
          />
        </Section>

        <Section id="settings">
          <P>Settings holds the users and the lists used across the system. Its tabs show only what you may open.</P>
          <H3>Business Profile</H3>
          <P>
            <B>Settings → Business Profile</B> (also the <B>Business Profile</B> button on System Users) holds the Business Name, Address, Contact Number and
            Email. They are printed at the top of every invoice and quotation (and their PDFs), in WhatsApp invoice and reminder messages, on reports and
            payslips. <B>Logo</B>: upload a PNG or JPG (up to 1 MB) — it shows at the top left of invoices and quotations and their PDFs; Replace or Remove it there. A preview shows the invoice header as you type. Only an Admin can save changes; they show on every invoice opened from then on,
            including old invoices printed again.
          </P>
          <H3>System Users and privileges</H3>
          <Bullets
            items={[
              <>
                <B>Add a user:</B> enter the full name, username, role (Admin, Manager, Cashier or Mechanic) and a starting password.
              </>,
              <>
                <B>Edit</B> changes the name, role or active status. <B>Reset password</B> sets a new password.
              </>,
              <>
                <B>Disable</B> a user who leaves. They are signed out on their next click and cannot sign in again. Their past work stays in the records.
              </>,
            ]}
          />
          <P>Each role starts with default privileges (see the table below). An Admin can change them for one person:</P>
          <Steps
            items={[
              <>
                Press <B>Privileges</B> on the user.
              </>,
              <>
                Tick what they may do in each section: <B>View</B>, <B>Add</B>, <B>Edit</B> and <B>Delete</B>. Use <B>Tick all</B>, <B>Clear all</B> or a
                role&apos;s defaults as a starting point.
              </>,
              <>
                Press <B>Save</B>. The change applies on that person&apos;s next click. <B>Back to defaults</B> returns them to their role&apos;s privileges.
              </>,
            ]}
          />
          <Note>
            Only an Admin can change privileges, create an Admin or give someone the Admin role. Admins always have every privilege. The last active Admin
            cannot be disabled.
          </Note>
          <H3>Lists</H3>
          <Table
            head={['Tab', 'Holds']}
            rows={[
              ['Service Types', 'Services ticked on job cards and reminders (Full Service, Oil Change…)'],
              ['Bike Models', 'Models offered when registering a bike, with their fuel type'],
              ['Suppliers', 'Supplier names and contacts used on supplier bills'],
              ['Cash Categories', 'Cash Ledger categories and sub categories, and whether they can be due'],
              [
                'Bank Categories',
                "Bank Ledger categories, each Income (deposits), Expense or Owner Drawings (withdrawals). Drawings don't count towards profit. Renaming one renames it on past entries; one in use can't be deleted, and can only switch between Expense and Owner Drawings",
              ],
              ['Activity History', 'Who did what and when, across the whole system'],
            ]}
          />
          <H3>Approvals (Staff edits wait for an Admin)</H3>
          <P>
            In the sections an Admin turns on under <B>Approvals → Sections that need approval</B>, when a Manager, Cashier or Mechanic edits or deletes a
            record the change is not saved yet: they see <B>Sent to an Admin for approval</B>, and it waits on the <B>Approvals</B> page (the menu shows how
            many are waiting). Adding new records is never held. Admins&apos; own changes always apply at once.
          </P>
          <Steps
            items={[
              <>
                An Admin opens <B>Approvals</B>: each request shows what it is, the record, who asked and the values they entered. <B>Approve</B> saves it
                exactly as entered, with the usual checks; if a check fails (say, the record was deleted meanwhile) it stays waiting with the reason.
              </>,
              <>
                <B>Reject</B> (with an optional reason) drops it — nothing changes. The person who asked can <B>Cancel request</B> while it is waiting, and
                sees each result under <B>Reviewed</B>.
              </>,
              <>
                Approved changes appear in Activity History as &quot;Requested by … (approved by …)&quot;. To start with, approval is on for customers,
                quotations, invoices, the Bank and Cash Ledgers, spare parts, supplier invoices, payroll, parts incentive and settings, and off for job cards,
                attendance and service reminders.
              </>,
            ]}
          />
        </Section>

        <Section id="privileges">
          <P>
            These apply until an Admin sets a person&apos;s own privileges (Settings → System Users → Privileges). A dash means the section is hidden. People
            whose privileges were set before Supplier Invoices, Staff Attendance and Incentive became their own sections keep the access they had through
            Spare Parts / Staff &amp; Payroll until an Admin saves their privileges again; Bank Ledger has to be ticked for them.
          </P>
          <Table
            head={['Section', 'Admin', 'Manager', 'Cashier', 'Mechanic']}
            rows={[
              ['Dashboard', 'View', 'View', 'View', 'View'],
              ['Service Reminders', 'All', 'All', 'View, Add, Edit', 'View'],
              ['Bike Registration', 'All', 'All', 'View, Add, Edit', 'View'],
              ['Job Cards', 'All', 'All', 'View, Add, Edit', 'View, Edit'],
              ['Quotations', 'All', 'All', 'View, Add, Edit', '—'],
              ['Invoices & Credit Ledger', 'All', 'All', 'View, Add, Edit', '—'],
              ['Parts Sales', 'All', 'All', 'View, Add', '—'],
              ['Bank Ledger', 'All', 'All', '—', '—'],
              ['Cash Ledger', 'All', 'All', 'View, Add', '—'],
              ['Spare Parts Stock', 'All', 'All', 'View', 'View'],
              ['Purchases (Supplier Invoices, Payments & Cheques)', 'All', 'All', 'View', 'View'],
              ['Staff & Payroll', 'All', 'All', '—', '—'],
              ['Staff Attendance', 'All', 'All', '—', '—'],
              ['Incentive', 'All', 'All', '—', '—'],
              ['Reports', 'View', 'View', '—', '—'],
              ['Settings (lists)', 'All', 'All', '—', '—'],
              ['System Users', 'All', '—', '—', '—'],
            ]}
          />
          <P>
            “All” means every action that section offers. Paying a supplier needs <B>Edit</B> on Spare Parts &amp; Supplier Bills. Changing an issued invoice
            needs <B>Edit</B> on Invoices.
          </P>
        </Section>

        <Section id="troubleshooting">
          <Table
            head={['Problem', 'What to do']}
            rows={[
              ['“Wrong username or password.”', 'Check the spelling and Caps Lock. Ask the Admin to reset your password'],
              ['“This user is disabled.”', 'Ask the Admin to enable your account'],
              ['Sent back to the sign-in page', 'Your session ended (after 7 days, or your account changed). Sign in again'],
              ['A page shows No access, or a button is missing', 'You lack that privilege. Ask the Admin to tick it under Privileges'],
              ['“You don’t have the … privilege”', 'Same as above: the Admin can grant it'],
              ["Can't add items to a finished job", 'Ask an Admin to change its status from Completed to In Progress first'],
              ["Can't delete a job card, bike or customer", 'It has an invoice or history attached, which must be kept'],
              ['“Motorcycle … is already registered.”', 'Search for the plate. The bike already exists, possibly under another customer'],
              ['Payment refused as more than the balance', 'Enter the remaining balance or less'],
              [
                'Cash in hand looks wrong',
                "Check the day's entries in the Cash Ledger. Card, bank and cheque payments are not counted as cash, and due expenses count only once paid",
              ],
              ['Stock looks wrong', 'Stock goes down when a job is invoiced or a part is sold, and up when a supplier bill is saved'],
            ]}
          />
          <P>
            For anything else, check <B>Settings → Activity History</B> to see who changed what and when.
          </P>
        </Section>
      </div>
    </div>
  );
}
