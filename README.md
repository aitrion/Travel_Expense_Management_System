This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Authentication setup

Authentication uses NextAuth Credentials with JWT sessions, the existing
MongoDB `User` model, bcrypt password hashes, and Gmail SMTP email OTP
verification for newly registered accounts. Email is sent through Nodemailer
using the configured application Gmail account; recipients can use Gmail,
Outlook, Yahoo, or company email addresses.

Add these values to the root `.env.local` file (which is ignored by Git):

```env
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>/<database>
NEXTAUTH_URL=http://localhost:3000
NEXTAUTH_SECRET=<random-secret-value>
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=<application-gmail-address>
SMTP_APP_PASSWORD=<gmail-app-password>
SMTP_FROM=<application-gmail-address>
```

Create an App Password for the application Gmail account after enabling
two-step verification in its Google Account security settings. Use that
App Password for `SMTP_APP_PASSWORD`, not the account's normal password.
`SMTP_FROM` should be the configured Gmail account address. Keep all SMTP
credentials private and restart the development server after changing them.

New accounts can sign in only after email verification. OTPs expire after 10
minutes, allow five incorrect attempts, and can be resent once per 60 seconds.

Generate a secret locally and keep it private:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Install dependencies and run the development server:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Visitors are sent to the
login page; create an account at `/register`. Authenticated pages belong under
`src/app/(protected)/` so the server-side route-group guard applies. Any
future API route that accesses user data must also call
`getAuthenticatedUser()` from `src/lib/auth-session.ts` and reject requests
without a session.

Run the project checks with:

```bash
npx tsc --noEmit
npm run lint
npm run build
```

## Profile and payment information

The protected profile page accepts international phone numbers and stores
them in E.164 format. Profile photos are uploaded securely to Cloudinary; set
these server-only environment variables to enable uploads:

```env
CLOUDINARY_CLOUD_NAME=<your-cloud-name>
CLOUDINARY_API_KEY=<your-api-key>
CLOUDINARY_API_SECRET=<your-api-secret>
```

Profile photo changes are staged locally and are uploaded or removed only when
the user saves profile changes. JPG, PNG, and WebP files up to 5 MB are
accepted. UPI QR codes and payment links are generated from a valid saved UPI
ID. The account-level visibility setting is used to initialize new trip
memberships; each membership can then be set independently to private, visible
to all active trip members, or visible only for pending settlements payable to
that member. UPI links do not confirm payment completion.

## Trip management

Authenticated users can manage trips from `/trips`. Creating a trip also adds
its creator as an active admin. Trip details are available only to active
members; only active admins can edit, cancel, archive, or permanently delete
trips. Currency choices come from the runtime's supported ISO currency codes
and cannot be changed after financial records exist. Cancelled trips remain
visible with a cancelled status and reject normal trip changes. Archiving
hides a trip from the default trip list without deleting its members or
financial records; admins can restore archived trips from the Archived Trips
section. New trips cannot start in the past. Edits may keep unchanged historical
dates, but changed dates cannot be set in the past. Permanent deletion is
available only when no expenses, expense splits, or settlements exist. Trip
dates are stored and compared as UTC calendar dates.

The trip creator or an active trip admin can end an active trip from its
details page. Ending a trip marks it completed without archiving it or removing
history. Completed trips and their expenses and summaries remain viewable, but
trip edits, expense changes, invitations, member removal, and payment-privacy
changes are disabled. The completion endpoint is
`POST /api/trips/[tripId]/complete`; it rejects unauthorized, archived,
cancelled, already completed, and expired trips.

The protected trip API provides `GET` and `POST` at `/api/trips`, plus
`GET`, `PATCH`, and `DELETE` at `/api/trips/[tripId]`. `DELETE` archives the
trip. Cancellation uses `POST /api/trips/[tripId]/cancel`; guarded permanent
deletion uses `DELETE /api/trips/[tripId]/permanent`; admins restore archived
trips with `POST /api/trips/[tripId]/restore`. A member manages their own
per-trip payment visibility with `GET` and `PATCH` at
`/api/trips/[tripId]/payment-privacy`. Profile updates, including pending
profile photo changes, use authenticated `PATCH /api/profile`. Trip creation
and permanent deletion use MongoDB transactions, so the MongoDB deployment
must support transactions.
The former `POST` and `DELETE /api/profile/avatar` photo endpoints return
`410 Gone`; photo changes must be saved with the rest of the profile.

## Trip members and invitations

Active trip admins can invite normalized email addresses from the trip details
page. Invitations expire after seven days, are sent using the configured Gmail
SMTP account, and contain a cryptographically random link whose token is stored
only as a hash. The link can also be copied or shared. Acceptance requires a
signed-in account with a verified email matching the invitation; new users
complete the normal registration and email OTP verification flow before
signing in to accept.

Admins can review and revoke invitations, retry delivery, and remove active
members. Removed memberships are retained as history and no longer grant trip
or payment access; existing expenses and settlements are not deleted. The
`Invitation` model requires invitee email/message fields and a partial unique
index for pending invitations. MongoDB must support transactions for
invitation creation, acceptance, and member removal. Ensure the updated
Mongoose indexes are applied when deploying the schema changes.

## Expense management

Active trip members can view trip expenses. Members with `canAddExpenses`
permission can create expenses with a payer selected independently from the
participants. Each expense stores its own participant shares; expenses are
never divided across the entire trip unless all trip members are selected.
Equal and custom splits are supported. Equal shares are calculated in integer
paise, with remainder paise distributed deterministically so shares total the
expense amount exactly. Custom shares must be non-negative and add up exactly
to the total. Percentage splits and receipt uploads are not part of this
milestone.

Expense creators and active trip admins can edit or delete expenses while the
trip is active and not archived, cancelled, or completed. Share records are replaced or removed in
the same MongoDB transaction as an expense edit or deletion. Members can view
paid totals separately from participant shares, category shares, and
participant-specific expense history. Expense and split amounts are stored as
integer paise. MongoDB transactions are required for expense creation,
editing, and deletion.

Trip expense APIs use `GET` and `POST` at
`/api/trips/[tripId]/expenses`; filters include category, payer, date range,
and title search. `PATCH` and `DELETE` at
`/api/trips/[tripId]/expenses/[expenseId]` update or remove an expense.
Run `npm test` for the split calculation acceptance tests, including the
eight-member Sprite and car example.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
