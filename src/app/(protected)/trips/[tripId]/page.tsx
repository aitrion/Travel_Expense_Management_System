import Link from "next/link";
import TripDetails from "@/components/trips/TripDetails";
import { requireAuthenticatedUser } from "@/lib/auth-session";

export default async function TripPage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const user = await requireAuthenticatedUser();
  const { tripId } = await params;

  return (
    <main className="min-h-screen bg-slate-50">
      <section className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
        <Link
          href="/trips"
          className="text-sm font-semibold text-indigo-700 hover:text-indigo-800"
        >
          ← Back to my trips
        </Link>
        <div className="mt-6">
          <TripDetails key={tripId} tripId={tripId} viewerId={user.id} />
        </div>
      </section>
    </main>
  );
}
