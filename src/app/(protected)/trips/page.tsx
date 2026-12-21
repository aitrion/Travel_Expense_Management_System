import Link from "next/link";
import LogoutButton from "@/components/auth/LogoutButton";
import TripList from "@/components/trips/TripList";
import { requireAuthenticatedUser } from "@/lib/auth-session";

export default async function TripsPage() {
  await requireAuthenticatedUser();

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <Link
            href="/dashboard"
            className="flex items-center gap-3 font-semibold text-slate-900"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-sm font-bold text-white">
              T
            </span>
            Travel Expenses
          </Link>
          <div className="flex items-center gap-2 sm:gap-3">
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
      <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link
              href="/dashboard"
              className="text-sm font-semibold text-indigo-700 hover:text-indigo-800"
            >
              ← Dashboard
            </Link>
            <p className="mt-5 text-sm font-semibold text-indigo-700">
              TRIP MANAGEMENT
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">
              My trips
            </h1>
          </div>
          <Link
            href="/trips/new"
            className="inline-flex rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Create trip
          </Link>
        </div>
        <TripList />
      </section>
    </main>
  );
}
