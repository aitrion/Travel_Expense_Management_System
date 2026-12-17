This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Authentication setup

Authentication uses NextAuth Credentials with JWT sessions, the existing
MongoDB `User` model, bcrypt password hashes, and Resend email OTP verification
for newly registered accounts.

Add these values to the root `.env.local` file (which is ignored by Git):

```env
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>/<database>
NEXTAUTH_URL=http://localhost:3000
NEXTAUTH_SECRET=<random-secret-value>
RESEND_API_KEY=<resend-api-key>
EMAIL_FROM=onboarding@resend.dev
```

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

The protected profile page uses international-format mobile numbers and
HTTPS-only profile photo URLs; direct photo uploads are not configured. UPI
QR codes and payment links are generated from the saved UPI ID. Access to
another trip member's payment information is restricted by active trip
membership and the recipient's visibility setting. UPI links do not confirm
payment completion.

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
