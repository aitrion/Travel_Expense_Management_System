"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import TripForm from "@/components/trips/TripForm";
import TripExpenses from "@/components/trips/TripExpenses";
import TripMembers from "@/components/trips/TripMembers";
import TripPaymentPrivacy from "@/components/trips/TripPaymentPrivacy";
import type { TripDetails as TripDetailsData } from "@/types/trip";

type TripResponse = {
  trip?: TripDetailsData;
  error?: string;
};

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

export default function TripDetails({
  tripId,
  viewerId,
}: {
  tripId: string;
  viewerId: string;
}) {
  const router = useRouter();
  const [trip, setTrip] = useState<TripDetailsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [ending, setEnding] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let active = true;

    async function loadTrip() {
      try {
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const response = await fetch(`/api/trips/${tripId}`, {
          cache: "no-store",
          headers: timeZone ? { "x-time-zone": timeZone } : undefined,
        });
        const result = (await response.json()) as TripResponse;
        if (!response.ok || !result.trip) {
          throw new Error(result.error ?? "We could not load this trip.");
        }
        if (active) {
          setTrip(result.trip);
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "We could not load this trip.",
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadTrip();
    return () => {
      active = false;
    };
  }, [tripId]);

  async function archiveTrip() {
    if (
      !window.confirm(
        `Archive "${trip?.name}"? Its financial and member history will be preserved.`,
      )
    ) {
      return;
    }

    setArchiving(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch(`/api/trips/${tripId}`, {
        method: "DELETE",
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "We could not archive this trip.");
        return;
      }
      router.push("/trips");
      router.refresh();
    } catch {
      setError("We could not archive this trip right now. Please try again.");
    } finally {
      setArchiving(false);
    }
  }

  async function cancelTrip() {
    if (
      !window.confirm(
        `Cancel "${trip?.name}"? This will mark the trip as cancelled and prevent normal trip changes. Existing trip and financial history will be preserved.`,
      )
    ) {
      return;
    }

    setCancelling(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch(`/api/trips/${tripId}/cancel`, {
        method: "POST",
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "We could not cancel this trip.");
        return;
      }
      setTrip((current) =>
        current ? { ...current, status: "cancelled" } : current,
      );
      setSuccess("This trip has been cancelled.");
    } catch {
      setError("We could not cancel this trip right now. Please try again.");
    } finally {
      setCancelling(false);
    }
  }

  async function endTrip() {
    if (
      !window.confirm(
        `End "${trip?.name}"? The trip will be marked completed. Existing expenses and trip history will remain accessible, but new expenses and other trip changes will no longer be allowed.`,
      )
    ) {
      return;
    }

    setEnding(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch(`/api/trips/${tripId}/complete`, {
        method: "POST",
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "We could not end this trip.");
        return;
      }
      setTrip((current) =>
        current ? { ...current, status: "completed" } : current,
      );
      setSuccess("This trip has been marked as completed.");
    } catch {
      setError("We could not end this trip right now. Please try again.");
    } finally {
      setEnding(false);
    }
  }

  async function restoreTrip() {
    setRestoring(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch(`/api/trips/${tripId}/restore`, {
        method: "POST",
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "We could not restore this trip.");
        return;
      }
      router.push("/trips");
      router.refresh();
    } catch {
      setError("We could not restore this trip right now.");
    } finally {
      setRestoring(false);
    }
  }

  async function permanentlyDeleteTrip() {
    if (
      window.prompt(
        `Permanent deletion cannot be undone. This is allowed only if no financial records exist. Type DELETE to remove "${trip?.name}".`,
      ) !== "DELETE"
    ) {
      return;
    }

    setDeleting(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch(`/api/trips/${tripId}/permanent`, {
        method: "DELETE",
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "We could not permanently delete this trip.");
        return;
      }
      router.push("/trips");
      router.refresh();
    } catch {
      setError("We could not permanently delete this trip right now.");
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <p role="status" className="py-12 text-center text-sm text-slate-600">
        Loading trip...
      </p>
    );
  }

  if (!trip) {
    return (
      <div>
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            {error}
          </p>
        )}
        {success && (
          <p
            role="status"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            {success}
          </p>
        )}
        <Link
          href="/trips"
          className="mt-5 inline-flex text-sm font-semibold text-indigo-700 hover:text-indigo-800"
        >
          Back to my trips
        </Link>
      </div>
    );
  }

  const isAdmin = trip.role === "admin" || trip.isCreator;
  const isCompleted = trip.status === "completed";

  return (
    <div className="space-y-6">
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      {success && (
        <p
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {success}
        </p>
      )}

      {editing ? (
        <TripForm
          mode="edit"
          tripId={tripId}
          initialValues={trip}
          onSaved={(updatedTrip) => {
            setTrip((current) =>
              current ? { ...current, ...updatedTrip } : current,
            );
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <>
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p
                  className={`text-sm font-semibold uppercase tracking-wide ${
                    trip.archived
                      ? "text-slate-600"
                      : trip.status === "cancelled"
                        ? "text-red-700"
                        : isCompleted
                          ? "text-emerald-700"
                          : "text-indigo-700"
                  }`}
                >
                  {trip.archived
                    ? "Archived"
                    : isCompleted
                      ? "Completed"
                      : trip.status}{" "}
                  trip
                </p>
                <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
                  {trip.name}
                </h1>
                <p className="mt-2 text-lg text-slate-600">
                  {trip.destination}
                </p>
              </div>
              <span className="rounded-full bg-indigo-50 px-3 py-1 text-sm font-semibold capitalize text-indigo-700">
                {trip.role}
              </span>
            </div>

            <dl className="mt-8 grid gap-6 border-t border-slate-100 pt-6 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Start date
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-900">
                  {formatDate(trip.startDate)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  End date
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-900">
                  {formatDate(trip.endDate)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Currency
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-900">
                  {trip.currency}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Created by
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-900">
                  {trip.creator.name}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Description
                </dt>
                <dd className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                  {trip.description || "No description provided."}
                </dd>
              </div>
            </dl>
          </section>

          {!trip.archived &&
            trip.status !== "cancelled" &&
            !isCompleted && <TripPaymentPrivacy tripId={tripId} />}

          <TripMembers
            tripId={tripId}
            tripName={trip.name}
            viewerId={viewerId}
            isAdmin={isAdmin}
            canInvite={
              !trip.archived &&
              trip.status !== "cancelled" &&
              !isCompleted
            }
            canRemoveMembers={
              !trip.archived &&
              trip.status !== "cancelled" &&
              !isCompleted
            }
          />

          <TripExpenses
            tripId={tripId}
            currency={trip.currency}
            viewerId={viewerId}
            isAdmin={isAdmin}
            canAddExpenses={trip.canAddExpenses}
            canChangeExpenses={
              !trip.archived &&
              trip.status !== "cancelled" &&
              !isCompleted
            }
            canChangeSettlements={
              !trip.archived && trip.status !== "cancelled"
            }
            isFinalSettlement={isCompleted}
          />

          {!trip.archived && (
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div>
                <h2 className="font-semibold text-slate-900">
                  {isAdmin ? "Trip administration" : "Trip actions"}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {isCompleted
                    ? "This trip is completed. Its expenses, summaries, and history remain accessible; new expenses and trip changes are disabled."
                    : trip.status === "cancelled"
                      ? "This trip is cancelled. Active members can archive it; admins can permanently delete it only if it has no financial records."
                      : isAdmin
                        ? "Edit, end, cancel, or archive this trip. Permanent deletion is allowed only when no financial records exist."
                        : "As an active member, you can archive this trip."}
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                {isAdmin &&
                  trip.status !== "cancelled" &&
                  !isCompleted && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setError("");
                        setEditing(true);
                      }}
                      className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                    >
                      Edit trip
                    </button>
                    <button
                      type="button"
                      onClick={endTrip}
                      disabled={ending || archiving || cancelling || deleting}
                      className="rounded-lg border border-emerald-300 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60"
                    >
                      {ending ? "Ending..." : "End trip"}
                    </button>
                    <button
                      type="button"
                      onClick={cancelTrip}
                      disabled={cancelling || ending || archiving || deleting}
                      className="rounded-lg border border-amber-300 px-4 py-2.5 text-sm font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-60"
                    >
                      {cancelling ? "Cancelling..." : "Cancel trip"}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={archiveTrip}
                  disabled={archiving || ending || cancelling || deleting}
                  className="rounded-lg border border-red-200 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                >
                  {archiving ? "Archiving..." : "Archive trip"}
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={permanentlyDeleteTrip}
                    disabled={deleting || archiving || ending || cancelling}
                    className="rounded-lg border border-red-700 px-4 py-2.5 text-sm font-semibold text-red-800 hover:bg-red-50 disabled:opacity-60"
                  >
                    {deleting ? "Deleting..." : "Permanently delete"}
                  </button>
                )}
              </div>
            </section>
          )}
          {trip.archived && (isAdmin || trip.isCreator) && (
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div>
                <h2 className="font-semibold text-slate-900">Archived trip</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Restore this trip to return it to the normal My Trips listing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void restoreTrip()}
                disabled={restoring}
                className="rounded-lg border border-indigo-200 px-4 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-60"
              >
                {restoring ? "Restoring..." : "Restore trip"}
              </button>
            </section>
          )}
        </>
      )}
    </div>
  );
}
