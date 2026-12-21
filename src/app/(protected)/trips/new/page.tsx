import Link from "next/link";
import TripForm from "@/components/trips/TripForm";
import { requireAuthenticatedUser } from "@/lib/auth-session";

export default async function NewTripPage() {
  await requireAuthenticatedUser();

  return (
    <main className="min-h-screen bg-slate-50">
      <section className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        <Link
          href="/trips"
          className="text-sm font-semibold text-indigo-700 hover:text-indigo-800"
        >
          ← Back to my trips
        </Link>
        <div className="mb-6 mt-6">
          <p className="text-sm font-semibold text-indigo-700">
            TRIP MANAGEMENT
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">
            Create a trip
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            You will be added as the trip administrator.
          </p>
        </div>
        <TripForm mode="create" />
      </section>
    </main>
  );
}
