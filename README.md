# MotoCare Pro — Bike Garage Management System

Next.js (App Router) + MySQL version of the HTML prototype in [`prototype/`](prototype/motocare_prototype.html).

| Module | Route | What it does |
| --- | --- | --- |
| Dashboard | `/` | KPIs, active job cards on the floor, low-stock banner |
| Customers & Bikes | `/customers`, `/customers/[id]` | Register owners + motorcycles, add bikes, edit details, full service & billing history |
| Job Cards | `/job-cards` | Open jobs, status workflow, assign mechanic, add/remove parts & labor, generate invoice |
| Quotations | `/quotations` | Itemized estimates, print, reject, convert to job card |
| Billing & Credit | `/billing` | POS / credit invoices, auto stock deduction, record credit installments, printable receipts |
| Inventory | `/inventory` | Parts & oil, add/edit, restock, low-stock filter, stock value |
| Payroll | `/payroll?month=YYYY-MM` | Per-month OT / bonus / advances, pay salary, printable payslip |
| Activity Log | `/activity-log` | Audit trail of every change, filter by module |

## Tech stack

- **Next.js 16** (App Router, Server Components, Server Actions), **React 19**, **TypeScript**
- **Tailwind CSS 4**, **lucide-react** icons
- **MySQL 8** via **mysql2** (connection pool, raw parameterised SQL, transactions)

## Getting started

```bash
npm install
cp .env.example .env.local      # then fill in your MySQL credentials
npm run db:reset                # creates the database, tables and demo data
npm run dev                     # http://localhost:3000
```

`.env.local`:

```
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_password
DB_NAME=tvs
```

> ⚠️ `npm run db:reset` **drops and recreates** every table in `DB_NAME`. Use `npm run db:schema` for empty tables without demo data.

Production: `npm run build && npm start`.

## Project structure

```
database/
  schema.sql            13 tables (InnoDB, foreign keys, unique doc numbers)
  seed.sql              demo data from the prototype
scripts/setup-db.mjs    runs schema.sql (+ seed.sql)
src/
  app/                  one folder per module: page.tsx (server, loads data) + *View.tsx (client UI)
  actions/              Server Actions — all writes, validated & wrapped in transactions
  components/           AppShell (sidebar/header), Modal, Toast, LineItemsEditor, InvoiceModal, …
  lib/
    db.ts               mysql2 pool, query/execute/withTransaction, doc-number generator, audit log
    data.ts             read queries used by pages
    types.ts            shared domain types
    config.ts           garage name/address on printouts, current user
```

## How the data flows

1. A page (Server Component) reads from MySQL through `src/lib/data.ts` and passes plain data to its client view.
2. The client view calls a Server Action in `src/actions/*`. Each action validates its input, writes inside a transaction, and adds an `activity_logs` row.
3. `revalidatePath('/', 'layout')` refreshes the page and the sidebar badges, and a toast shows the result.

## Business rules

- **Invoices** are created in a single transaction: invoice + items + initial payment + stock deduction + job card set to *Completed* + audit log. Parts that fall to their reorder level log a *System* low-stock warning.
- A job card can be invoiced **once** (`invoices.job_card_id` is UNIQUE). After that its items are locked.
- Invoicing a job always uses the job's items from the database, not what the browser sends.
- Converting a quotation copies its items to a new job card. The quotation discount is pre-filled when that job is invoiced.
- Credit payments can't exceed the remaining balance. Status moves *Unpaid Credit → Partial Credit → Paid*.
- Payroll is stored per staff member per month (`payroll_records`). A month without a record uses the defaults (26 days, no OT). Once paid, the net amount is saved and that month is locked.
- Document numbers are sequential per year: `JOB-2026-087`, `QT-2026-020`, `INV-2026-142`, `CUST-1005`.

## Next steps (not in the prototype)

- Authentication & roles (e.g. Auth.js). Every action currently logs as the user in `src/lib/config.ts`.
- SMS / WhatsApp notification when a bike is *Ready for Pickup*.
- Reports (daily sales, mechanic productivity, parts profit) and CSV export.
