# Travel Expense Management System

A full-stack web application built with Next.js, TypeScript, and MongoDB to help friends manage trip expenses, split costs fairly, track individual balances, and simplify group travel expense management.

**Live Application:** https://trip-expense-manager-app.netlify.app

**Repository:** https://github.com/aitrion/Travel_Expense_Management_System

## Features

### 1. Authentication and Security
- User registration and login.
- Secure password hashing using bcrypt.
- NextAuth Credentials authentication with JWT sessions.
- Email OTP verification for new accounts.
- Email OTP password reset with rate limits and password-change session invalidation.
- Browser-session authentication cookies.
- OTP expiration, attempt limits, and resend cooldown.
- Protected pages and authenticated API routes.

### 2. User Profile Management
- Update personal information and mobile number.
- Upload profile photos using Cloudinary.
- Save a UPI ID and registered phone number. The application generates UPI payment links and QR codes from the saved UPI ID; settlement links and QR codes can include the exact amount for INR payments. QR images are not uploaded.
- Set payment visibility for new trip memberships and configure privacy separately for each trip:
  - **Private:** trip members cannot view payment details.
  - **Trip Members:** active members of that trip can view payment details.
  - **Receiving Only:** details are available to members only for a pending settlement payable to that user.

### 3. Trip Management
- Create and manage trips.
- Set destination, travel dates, and currency.
- View trip details and active members.
- Edit, archive, and restore trips.
- Cancel trips.
- End trips and mark them as completed.
- Preserve expense history and summaries after trip completion.

### 4. Members and Invitations
- Invite people using their email addresses.
- Secure invitation links with expiration.
- Accept invitations using verified email accounts.
- Manage pending invitations.
- Revoke invitations and remove members.
- Role-based permissions for trip administrators and members.

### 5. Expense Management
- Add, edit, delete, and view expenses.
- Select the person who paid for an expense.
- Select specific participants for each expense.
- Equal and custom expense splitting.
- Filter expenses by category, payer, date, and title.
- Track individual expense shares.

**Example:**

For a trip with 8 members:

- Sprite: ₹600 shared among 6 members = ₹100 each.
- Car: ₹4,000 shared among all 8 members = ₹500 each.

Only the selected participants are charged for each expense. Everyone's individual share is calculated separately.

### 6. Trip Summary
- Overall trip expense summary.
- Individual member expense summaries.
- Total amount paid by each member.
- Individual expense shares.
- Net balances showing who owes money and who has paid more than their allocated share.

### 7. Trip Completion
- End an active trip with confirmation.
- Mark the trip as completed.
- Preserve trip expenses and summaries.
- Lock expense modifications after completion while keeping outstanding settlements available to record and confirm.
- Completed or expired trips allow settlement activity; cancelled or archived trips do not accept settlement changes.

### 8. Settlement Recording
- Record full or partial payments between active trip members while a trip is upcoming or ongoing.
- Generate a final settlement plan for completed or expired trips, showing amounts to pay and receive; partial payments can be made against an obligation.
- Payments are made in an external UPI app, not processed by the application. The sender records a payment as **Pending**; the recipient can confirm or reject it, and only the sender can cancel their own pending payment. **Receiving Only** requires a pending settlement before payment details are shown.
- Only confirmed settlements change adjusted balances. Pending, rejected, and cancelled payments do not reduce outstanding obligations, and original expense totals and shares remain unchanged.
- View payment history, including sender, recipient, amount, date, and status, along with adjusted balances.
- View available recipient UPI details and phone number, plus generated payment links and amount-specific QR codes for INR payments, subject to that trip's payment privacy settings.

## Technology Stack

| Technology | Purpose |
|---|---|
| Next.js 16 | Full-stack application framework |
| React | User interface |
| TypeScript | Type safety |
| Tailwind CSS | Styling and responsive design |
| MongoDB Atlas | Database |
| Mongoose | MongoDB object modeling |
| NextAuth.js | Authentication |
| bcrypt | Password hashing |
| Nodemailer | Email OTP and invitations |
| Cloudinary | Image uploads |
| Netlify | Application deployment |
| Git & GitHub | Version control |

## Project Setup

### Prerequisites

- Node.js 22 or later
- npm
- MongoDB Atlas account
- Cloudinary account
- Gmail account with two-step verification and an App Password

### 1. Clone the repository

```bash
git clone git@github.com:aitrion/Travel_Expense_Management_System.git
cd Travel_Expense_Management_System
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env.local` file in the project root.

```env
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>/<database>

NEXTAUTH_URL=http://localhost:3000
NEXTAUTH_SECRET=<your-random-secret>

CLOUDINARY_CLOUD_NAME=<your-cloud-name>
CLOUDINARY_API_KEY=<your-api-key>
CLOUDINARY_API_SECRET=<your-api-secret>

SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=<application-gmail-address>
SMTP_APP_PASSWORD=<gmail-app-password>
SMTP_FROM=<application-gmail-address>
```

Replace the placeholders with your actual credentials.

**Important:**
- Never commit `.env.local` or expose credentials.
- Use a Gmail App Password instead of your normal Gmail password.
- Configure the production environment variables separately in Netlify.
- Set `NEXTAUTH_URL` in production to your deployed application URL.

Generate a secure NextAuth secret using:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

### 4. Run the development server

```bash
npm run dev
```

Open http://localhost:3000 in your browser.

## Testing

Run the following commands before deploying changes:

```bash
npm test
npm run lint
npm run build
```

The production build also runs the TypeScript check.

## Deployment

The application is deployed using **Netlify** and connected to the GitHub repository.

- Production branch: `main`
- Hosting platform: Netlify
- Production URL: https://trip-expense-manager-app.netlify.app
- Deployments are triggered automatically when changes are pushed to the production branch.
- Deploy Previews are available for supported pull requests.

Configure all required production environment variables in Netlify before deploying.

## Project Structure

```text
travel-expense-management-system/
├── public/
├── src/
│   ├── app/
│   │   ├── (protected)/
│   │   ├── api/
│   │   ├── forgot-password/
│   │   ├── invitations/
│   │   ├── login/
│   │   ├── register/
│   │   ├── verify-email/
│   │   ├── favicon.ico
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── components/
│   ├── lib/
│   ├── models/
│   └── types/
├── tests/
├── .gitignore
├── AGENTS.md
├── eslint.config.mjs
├── next.config.ts
├── package.json
├── package-lock.json
├── tsconfig.json
└── README.md
```

## Future Improvements

- Exportable trip expense reports.
- Additional trip expense analytics.

## Security

- Authentication-protected application routes and APIs.
- Secure password hashing.
- Hashed email verification and invitation tokens.
- Hashed, expiring password reset codes and one-time reset proofs.
- Server-side authorization and validation.
- Sensitive environment variables excluded from version control.

---

**Travel Expense Management System**
Built to make group travel expense management simpler, fairer, and more transparent.