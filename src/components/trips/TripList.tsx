"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { TripStatus, TripSummary } from "@/types/trip";

type TripsResponse = {
  trips?: TripSummary[];
  archivedTrips?: TripSummary[];
  error?: string;
};

const PRIMARY_SECTIONS: { status: TripStatus; title: string; empty: string }[] = [
  { status: "ongoing", title: "Ongoing", empty: "No trips are ongoing." },
  { status: "upcoming", title: "Upcoming", empty: "No upcoming trips." },
];

const SECONDARY_SECTIONS: {
  view: "completed" | "cancelled";
  status: TripStatus;
  title: string;
  empty: string;
}[] = [
  {
    view: "completed",
    status: "completed",
    title: "Completed trips",
    empty: "No completed trips.",
  },
  {
    view: "cancelled",
    status: "cancelled",
    title: "Cancelled trips",
    empty: "No trips are cancelled.",
  },
];

type TripListView = "main" | "completed" | "cancelled" | "archived";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

function TripCard({ trip }: { trip: TripSummary }) {
  return (
    <Link
      href={`/trips/${trip.id}`}
      className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-200 hover:shadow-md"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-semibold text-slate-900 group-hover:text-indigo-700">
            {trip.name}
          </h3>
          <p className="mt-1 text-sm text-slate-600">{trip.destination}</p>
        </div>
        <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold capitalize text-indigo-700">
          {trip.role}
        </span>
      </div>
      <p className="mt-4 text-sm text-slate-600">
        {formatDate(trip.startDate)} – {formatDate(trip.endDate)}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full bg-slate-100 px-3 py-1 font-medium capitalize text-slate-700">
          {trip.status}
        </span>
        <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">
          {trip.currency}
        </span>
      </div>
    </Link>
  );
}

function ArchivedTripCard({
  trip,
  restoring,
  onRestore,
}: {
  trip: TripSummary;
  restoring: boolean;
  onRestore: () => void;
}) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-semibold text-slate-900">
            <Link
              href={`/trips/${trip.id}`}
              className="hover:text-indigo-700"
            >
              {trip.name}
            </Link>
          </h3>
          <p className="mt-1 text-sm text-slate-600">{trip.destination}</p>
        </div>
        <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold capitalize text-indigo-700">
          {trip.role}
        </span>
      </div>
      <p className="mt-4 text-sm text-slate-600">
        {formatDate(trip.startDate)} – {formatDate(trip.endDate)}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full bg-slate-100 px-3 py-1 font-medium capitalize text-slate-700">
          {trip.status}
        </span>
        <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">
          {trip.currency}
        </span>
      </div>
      {(trip.role === "admin" || trip.isCreator) && (
        <button
          type="button"
          onClick={onRestore}
          disabled={restoring}
          className="mt-5 rounded-lg border border-indigo-200 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-60"
        >
          {restoring ? "Restoring..." : "Restore trip"}
        </button>
      )}
    </article>
  );
}

export default function TripList() {
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [archivedTrips, setArchivedTrips] = useState<TripSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<TripListView>("main");
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [restoringId, setRestoringId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadTrips() {
      try {
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const response = await fetch("/api/trips", {
          cache: "no-store",
          headers: timeZone ? { "x-time-zone": timeZone } : undefined,
        });
        const result = (await response.json()) as TripsResponse;
        if (!response.ok || !result.trips || !result.archivedTrips) {
          throw new Error(result.error ?? "We could not load your trips.");
        }
        if (active) {
          setTrips(result.trips);
          setArchivedTrips(result.archivedTrips);
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "We could not load your trips.",
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadTrips();
    return () => {
      active = false;
    };
  }, []);

  async function restoreTrip(trip: TripSummary) {
    setRestoringId(trip.id);
    setActionError("");
    try {
      const response = await fetch(`/api/trips/${trip.id}/restore`, {
        method: "POST",
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(result.error ?? "We could not restore this trip.");
        return;
      }

      setArchivedTrips((current) =>
        current.filter((archivedTrip) => archivedTrip.id !== trip.id),
      );
      setTrips((current) =>
        [...current, trip].sort((left, right) =>
          left.startDate.localeCompare(right.startDate),
        ),
      );
      setView("main");
    } catch {
      setActionError("We could not restore this trip right now.");
    } finally {
      setRestoringId(null);
    }
  }

  if (loading) {
    return (
      <p role="status" className="py-12 text-center text-sm text-slate-600">
        Loading your trips...
      </p>
    );
  }

  if (error) {
    return (
      <p
        role="alert"
        className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
      >
        {error}
      </p>
    );
  }

  return (
    <div className="space-y-8">
      {actionError && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {actionError}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            {view === "main"
              ? "My Trips"
              : view === "archived"
                ? "Archived Trips"
                : SECONDARY_SECTIONS.find((section) => section.view === view)
                    ?.title}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {view === "main"
              ? "Your ongoing and upcoming trips."
              : view === "archived"
                ? "Archived trips are hidden from your normal trip list."
                : "Trips that are no longer active."}
          </p>
        </div>
        {view !== "main" && (
          <button
            type="button"
            onClick={() => setView("main")}
            className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-white"
          >
            Back to My Trips
          </button>
        )}
      </div>
      {view === "main" && (
        <>
          {trips.filter((trip) => trip.status === "ongoing" || trip.status === "upcoming")
            .length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
              <h2 className="text-xl font-semibold text-slate-900">
                Your next trip starts here
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Create a trip to keep its plans and shared expenses together.
              </p>
              <Link
                href="/trips/new"
                className="mt-6 inline-flex rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Create a trip
              </Link>
            </div>
          )}
          <div className="space-y-8">
            {PRIMARY_SECTIONS.map((section) => {
              const sectionTrips = trips.filter(
                (trip) => trip.status === section.status,
              );
              return (
                <section key={section.status}>
                  <div className="mb-4 flex items-baseline justify-between gap-3">
                    <h2 className="text-xl font-semibold text-slate-900">
                      {section.title}
                    </h2>
                    <span className="text-sm text-slate-500">
                      {sectionTrips.length}
                    </span>
                  </div>
                  {sectionTrips.length === 0 ? (
                    <p className="rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-500">
                      {section.empty}
                    </p>
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {sectionTrips.map((trip) => (
                        <TripCard key={trip.id} trip={trip} />
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
          <nav
            aria-label="Other trip lists"
            className="flex flex-wrap gap-3 border-t border-slate-200 pt-6"
          >
            {SECONDARY_SECTIONS.map((section) => {
              const count = trips.filter(
                (trip) => trip.status === section.status,
              ).length;
              return (
                <button
                  key={section.view}
                  type="button"
                  onClick={() => setView(section.view)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-indigo-200 hover:bg-indigo-50"
                >
                  {section.title} ({count})
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setView("archived")}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-indigo-200 hover:bg-indigo-50"
            >
              Archived trips ({archivedTrips.length})
            </button>
          </nav>
        </>
      )}
      {view === "archived" &&
        (archivedTrips.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-500">
            You have no archived trips.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {archivedTrips.map((trip) => (
              <ArchivedTripCard
                key={trip.id}
                trip={trip}
                restoring={restoringId === trip.id}
                onRestore={() => void restoreTrip(trip)}
              />
            ))}
          </div>
        ))}
      {(view === "completed" || view === "cancelled") &&
        SECONDARY_SECTIONS.filter((section) => section.view === view).map(
          (section) => {
            const sectionTrips = trips.filter(
              (trip) => trip.status === section.status,
            );
            return sectionTrips.length === 0 ? (
              <p
                key={section.view}
                className="rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-500"
              >
                {section.empty}
              </p>
            ) : (
              <div
                key={section.view}
                className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
              >
                {sectionTrips.map((trip) => (
                  <TripCard key={trip.id} trip={trip} />
                ))}
              </div>
            );
          },
        )}
    </div>
  );
}
