"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type InvitationData = {
  invitation?: {
    email: string;
    status: "pending" | "accepted" | "revoked" | "expired" | "unavailable";
    expiresAt: string;
    acceptedAt: string | null;
  };
  trip?: {
    name: string;
    destination: string;
    startDate: string;
    endDate: string;
  };
  inviterName?: string;
  error?: string;
};

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(value));
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "long",
    timeStyle: "short",
  }).format(new Date(value));
}

export default function InvitationAcceptance({
  token,
  viewerEmail,
}: {
  token: string;
  viewerEmail: string | null;
}) {
  const router = useRouter();
  const [data, setData] = useState<InvitationData | null>(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadInvitation() {
      try {
        const response = await fetch(
          `/api/invitations/${encodeURIComponent(token)}`,
          { cache: "no-store" },
        );
        const result = (await response.json()) as InvitationData;
        if (!response.ok || !result.invitation || !result.trip) {
          throw new Error(
            result.error ?? "We could not load this invitation.",
          );
        }
        if (active) {
          setData(result);
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "We could not load this invitation.",
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadInvitation();
    return () => {
      active = false;
    };
  }, [token]);

  const invitation = data?.invitation;
  const trip = data?.trip;
  const hasMatchingEmail =
    Boolean(viewerEmail) &&
    viewerEmail?.trim().toLowerCase() === invitation?.email;
  const acceptancePath = `/invitations/accept/${token}`;
  const loginParams = new URLSearchParams({
    callbackUrl: acceptancePath,
    ...(invitation?.email ? { email: invitation.email } : {}),
  });
  const loginHref = `/login?${loginParams.toString()}`;
  const registerParams = new URLSearchParams({
    invite: token,
    ...(invitation?.email ? { email: invitation.email } : {}),
  });
  const registerHref = `/register?${registerParams.toString()}`;

  async function acceptInvitation() {
    setAccepting(true);
    setError("");

    try {
      const response = await fetch(
        `/api/invitations/${encodeURIComponent(token)}`,
        { method: "POST" },
      );
      const result = (await response.json()) as {
        tripId?: string;
        error?: string;
      };
      if (!response.ok || !result.tripId) {
        setError(result.error ?? "We could not accept this invitation.");
        return;
      }

      try {
        window.sessionStorage.removeItem("pendingInvitationToken");
      } catch {
        // Membership was created successfully on the server.
      }
      router.replace(`/trips/${result.tripId}`);
      router.refresh();
    } catch {
      setError("We could not accept this invitation right now.");
    } finally {
      setAccepting(false);
    }
  }

  if (loading) {
    return (
      <p role="status" className="py-16 text-center text-sm text-slate-600">
        Loading invitation...
      </p>
    );
  }

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-9">
      <p className="text-sm font-semibold uppercase tracking-wide text-indigo-700">
        Travel Expenses
      </p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
        Trip invitation
      </h1>

      {error && (
        <p
          role="alert"
          className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      {trip && invitation && (
        <>
          <div className="mt-7 border-t border-slate-100 pt-6">
            <p className="text-sm text-slate-600">
              {data?.inviterName} invited{" "}
              <span className="font-medium text-slate-900">
                {invitation.email}
              </span>{" "}
              to join
            </p>
            <h2 className="mt-2 text-xl font-semibold text-slate-900">
              {trip.name}
            </h2>
            <p className="mt-1 text-slate-600">{trip.destination}</p>
            <p className="mt-4 text-sm text-slate-600">
              {formatDate(trip.startDate)} – {formatDate(trip.endDate)}
            </p>
            <p className="mt-2 text-sm text-slate-600">
              Invitation expires {formatDateTime(invitation.expiresAt)}.
            </p>
          </div>

          {invitation.status === "pending" ? (
            viewerEmail ? (
              hasMatchingEmail ? (
                <button
                  type="button"
                  onClick={() => void acceptInvitation()}
                  disabled={accepting}
                  className="mt-7 flex h-12 w-full items-center justify-center rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {accepting ? "Joining trip..." : "Accept invitation"}
                </button>
              ) : (
                <div className="mt-7 space-y-4">
                  <p
                    role="alert"
                    className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
                  >
                    You are signed in as {viewerEmail}. This invitation is
                    addressed to {invitation.email}; switch accounts to
                    continue.
                  </p>
                  <button
                    type="button"
                    onClick={() => void signOut({ callbackUrl: loginHref })}
                    className="flex h-12 w-full items-center justify-center rounded-lg border border-indigo-200 px-4 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
                  >
                    Switch account
                  </button>
                </div>
              )
            ) : (
              <div className="mt-7 grid gap-3 sm:grid-cols-2">
                <Link
                  href={loginHref}
                  className="flex h-12 items-center justify-center rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  Sign in to accept
                </Link>
                <Link
                  href={registerHref}
                  className="flex h-12 items-center justify-center rounded-lg border border-indigo-200 px-4 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                  Create an account
                </Link>
              </div>
            )
          ) : (
            <p
              role="status"
              className="mt-7 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700"
            >
              {invitation.status === "accepted"
                ? "This invitation has already been accepted."
                : invitation.status === "expired"
                  ? "This invitation has expired."
                  : invitation.status === "revoked"
                    ? "This invitation has been revoked."
                    : "This trip is no longer accepting invitations."}
            </p>
          )}
        </>
      )}
    </article>
  );
}
