import Link from "next/link";
import LogoutButton from "@/components/auth/LogoutButton";
import { requireAuthenticatedUser } from "@/lib/auth-session";

export default async function DashboardPage() {
  const user = await requireAuthenticatedUser();

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <a
            href="/dashboard"
            className="flex items-center gap-3 font-semibold text-slate-900"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-sm font-bold text-white">
              T
            </span>
            Travel Expenses
          </a>
          <div className="flex items-center gap-3">
            <Link
              href="/profile"
              className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Profile
            </Link>
            <LogoutButton />
          </div>
        </div>
      </header>
      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <p className="text-sm font-semibold text-indigo-700">DASHBOARD</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
          Welcome, {user.name || user.email}
        </h1>
        <p className="mt-3 max-w-2xl text-slate-600">
          Your account is ready. Trip and expense management will be available
          here as those features are added.
        </p>
        <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-white p-8 text-sm text-slate-500">
          Your trips and shared expenses will appear here.
        </div>
      </section>
    </main>
  );
}
