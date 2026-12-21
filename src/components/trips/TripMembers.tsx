"use client";

import Image from "next/image";
import { useEffect, useState, type FormEvent } from "react";

type TripMember = {
  userId: string;
  name: string;
  email: string;
  avatar: string | null;
  role: "admin" | "member";
  status: "active";
  joinedAt: string;
  isCreator: boolean;
};

type TripInvitation = {
  id: string;
  email: string;
  message: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  inviterName: string;
  expiresAt: string;
  acceptedAt: string | null;
  invitedAt: string;
};

type MembersResponse = {
  members?: TripMember[];
  error?: string;
};

type InvitationsResponse = {
  invitations?: TripInvitation[];
  error?: string;
};

type InvitationActionResponse = {
  invitation?: Pick<TripInvitation, "id" | "email" | "status" | "expiresAt">;
  invitationUrl?: string;
  emailSent?: boolean;
  error?: string;
};

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

export default function TripMembers({
  tripId,
  tripName,
  viewerId,
  isAdmin,
  canInvite,
  canRemoveMembers,
}: {
  tripId: string;
  tripName: string;
  viewerId: string;
  isAdmin: boolean;
  canInvite: boolean;
  canRemoveMembers: boolean;
}) {
  const [members, setMembers] = useState<TripMember[]>([]);
  const [invitations, setInvitations] = useState<TripInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [createdInvitation, setCreatedInvitation] =
    useState<InvitationActionResponse | null>(null);

  useEffect(() => {
    let active = true;

    async function loadData() {
      setLoading(true);

      try {
        const [membersResponse, invitationsResponse] = await Promise.all([
          fetch(`/api/trips/${tripId}/members`, { cache: "no-store" }),
          isAdmin
            ? fetch(`/api/trips/${tripId}/invitations`, {
                cache: "no-store",
              })
            : Promise.resolve(null),
        ]);
        const membersResult =
          (await membersResponse.json()) as MembersResponse;
        if (!membersResponse.ok || !membersResult.members) {
          throw new Error(
            membersResult.error ?? "We could not load trip members.",
          );
        }

        let invitationsResult: InvitationsResponse | null = null;
        if (invitationsResponse) {
          invitationsResult =
            (await invitationsResponse.json()) as InvitationsResponse;
          if (!invitationsResponse.ok || !invitationsResult.invitations) {
            throw new Error(
              invitationsResult.error ?? "We could not load invitations.",
            );
          }
        }

        if (active) {
          setMembers(membersResult.members);
          setInvitations(invitationsResult?.invitations ?? []);
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "We could not load trip members.",
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadData();
    return () => {
      active = false;
    };
  }, [tripId, isAdmin, refreshVersion]);

  async function createInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSending(true);
    setError("");
    setNotice("");
    setCreatedInvitation(null);

    try {
      const response = await fetch(`/api/trips/${tripId}/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, message }),
      });
      const result =
        (await response.json()) as InvitationActionResponse;
      if (result.invitation && result.invitationUrl) {
        setCreatedInvitation(result);
        setEmail("");
        setMessage("");
        if (result.emailSent) {
          setNotice("Invitation created and email sent.");
        } else {
          setError(
            result.error ??
              "The invitation is saved, but its email could not be sent. Copy the link or retry delivery.",
          );
        }
        setRefreshVersion((version) => version + 1);
        return;
      }
      setError(result.error ?? "We could not create this invitation.");
    } catch {
      setError("We could not create this invitation right now.");
    } finally {
      setSending(false);
    }
  }

  async function retryDelivery(invitation: TripInvitation) {
    setBusyAction(`retry:${invitation.id}`);
    setError("");
    setNotice("");
    setCreatedInvitation(null);

    try {
      const response = await fetch(
        `/api/trips/${tripId}/invitations/${invitation.id}/resend`,
        { method: "POST" },
      );
      const result =
        (await response.json()) as InvitationActionResponse;
      if (result.invitation && result.invitationUrl) {
        setCreatedInvitation(result);
        if (result.emailSent) {
          setNotice(`Invitation email sent to ${invitation.email}.`);
        } else {
          setError(
            result.error ??
              "Email delivery failed. Copy the refreshed link or retry.",
          );
        }
        setRefreshVersion((version) => version + 1);
        return;
      }
      setError(result.error ?? "We could not resend this invitation.");
    } catch {
      setError("We could not resend this invitation right now.");
    } finally {
      setBusyAction("");
    }
  }

  async function revokeInvitation(invitation: TripInvitation) {
    if (
      !window.confirm(
        `Revoke the pending invitation for ${invitation.email}? Its link will stop working.`,
      )
    ) {
      return;
    }

    setBusyAction(`revoke:${invitation.id}`);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/trips/${tripId}/invitations/${invitation.id}`,
        { method: "DELETE" },
      );
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "We could not revoke this invitation.");
        return;
      }
      setNotice(`Invitation for ${invitation.email} revoked.`);
      setCreatedInvitation(null);
      setRefreshVersion((version) => version + 1);
    } catch {
      setError("We could not revoke this invitation right now.");
    } finally {
      setBusyAction("");
    }
  }

  async function removeMember(member: TripMember) {
    if (
      !window.confirm(
        `Remove ${member.name} from this trip? Their membership will be marked removed; expense and settlement history will remain.`,
      )
    ) {
      return;
    }

    setBusyAction(`remove:${member.userId}`);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/trips/${tripId}/members/${member.userId}`,
        { method: "DELETE" },
      );
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "We could not remove this member.");
        return;
      }
      setNotice(`${member.name} was removed from the trip.`);
      setRefreshVersion((version) => version + 1);
    } catch {
      setError("We could not remove this member right now.");
    } finally {
      setBusyAction("");
    }
  }

  async function copyInvitationLink() {
    if (!createdInvitation?.invitationUrl) {
      return;
    }

    try {
      await navigator.clipboard.writeText(createdInvitation.invitationUrl);
      setNotice("Invitation link copied.");
    } catch {
      setError("We could not copy the link. Select and copy it manually.");
    }
  }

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
      {notice && (
        <p
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </p>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Members</h2>
            <p className="mt-1 text-sm text-slate-500">
              Active members and their trip roles.
            </p>
          </div>
          {!loading && (
            <span className="text-sm text-slate-500">
              {members.length} {members.length === 1 ? "member" : "members"}
            </span>
          )}
        </div>

        {loading ? (
          <p role="status" className="mt-6 text-sm text-slate-600">
            Loading members...
          </p>
        ) : members.length === 0 ? (
          <p className="mt-6 rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-600">
            No active members were found.
          </p>
        ) : (
          <ul className="mt-6 divide-y divide-slate-100">
            {members.map((member) => (
              <li
                key={member.userId}
                className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {member.avatar ? (
                    <Image
                      src={member.avatar}
                      alt=""
                      width={44}
                      height={44}
                      unoptimized
                      className="h-11 w-11 rounded-full object-cover"
                    />
                  ) : (
                    <span
                      aria-label={`${member.name} profile photo`}
                      role="img"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-sm font-semibold text-indigo-700"
                    >
                      {getInitials(member.name)}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900">
                      {member.name}
                      {member.isCreator && (
                        <span className="ml-2 text-xs font-medium text-slate-500">
                          Creator
                        </span>
                      )}
                    </p>
                    <p className="truncate text-sm text-slate-600">
                      {member.email}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Joined {formatDate(member.joinedAt)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold capitalize text-emerald-700">
                    {member.status}
                  </span>
                  <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold capitalize text-indigo-700">
                    {member.role}
                  </span>
                  {isAdmin &&
                    canRemoveMembers &&
                    member.userId !== viewerId &&
                    !member.isCreator && (
                      <button
                        type="button"
                        onClick={() => void removeMember(member)}
                        disabled={busyAction === `remove:${member.userId}`}
                        className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                      >
                        {busyAction === `remove:${member.userId}`
                          ? "Removing..."
                          : "Remove"}
                      </button>
                    )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {canInvite && isAdmin && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">
              Invite Members
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Invitations are private to the invited email and expire after
              seven days.
            </p>
          </div>

          <form
            onSubmit={createInvitation}
            className="mt-5 space-y-4"
          >
            <div>
              <label
                htmlFor={`invite-email-${tripId}`}
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                Invitee email
              </label>
              <input
                id={`invite-email-${tripId}`}
                type="email"
                required
                maxLength={254}
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="person@example.com"
                className="h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
              />
            </div>
            <div>
              <label
                htmlFor={`invite-message-${tripId}`}
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                Optional message
              </label>
              <textarea
                id={`invite-message-${tripId}`}
                rows={3}
                maxLength={500}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Add a note to your invitation"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
              />
              <p className="mt-1 text-right text-xs text-slate-500">
                {message.length}/500
              </p>
            </div>
            <button
              type="submit"
              disabled={sending || !email.trim()}
              className="flex h-11 w-full items-center justify-center rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              {sending ? "Creating invitation..." : "Create and send invitation"}
            </button>
          </form>

          {createdInvitation?.invitationUrl && createdInvitation.invitation && (
            <div className="mt-6 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-indigo-950">
                    Invitation link
                  </h3>
                  <p className="mt-1 text-sm text-indigo-900">
                    {createdInvitation.invitation.email} · expires{" "}
                    {formatDateTime(createdInvitation.invitation.expiresAt)}
                  </p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    createdInvitation.emailSent
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-900"
                  }`}
                >
                  Pending ·{" "}
                  {createdInvitation.emailSent ? "email sent" : "email not sent"}
                </span>
              </div>
              <label
                htmlFor={`invite-link-${tripId}`}
                className="sr-only"
              >
                Invitation URL
              </label>
              <input
                id={`invite-link-${tripId}`}
                readOnly
                value={createdInvitation.invitationUrl}
                onFocus={(event) => event.currentTarget.select()}
                className="mt-4 h-11 w-full rounded-lg border border-indigo-200 bg-white px-3 text-sm text-slate-700"
              />
              <div className="mt-3 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void copyInvitationLink()}
                  className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  Copy link
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `You're invited to join ${tripName}. Accept here: ${createdInvitation.invitationUrl}`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-indigo-200 bg-white px-4 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                  Share on WhatsApp
                </a>
              </div>
            </div>
          )}
        </section>
      )}

      {isAdmin && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">
              Pending Invitations
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Invitation links are only shown when they are created or
              refreshed; this list never returns token data.
            </p>
          </div>

          {loading ? (
            <p role="status" className="mt-5 text-sm text-slate-600">
              Loading invitations...
            </p>
          ) : invitations.length === 0 ? (
            <p className="mt-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-600">
              There are no invitations yet.
            </p>
          ) : (
            <ul className="mt-5 divide-y divide-slate-100">
              {invitations.map((invitation) => (
                <li
                  key={invitation.id}
                  className="py-4 first:pt-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-all font-semibold text-slate-900">
                        {invitation.email}
                      </p>
                      <p className="mt-1 text-sm text-slate-600">
                        Invited by {invitation.inviterName} on{" "}
                        {formatDate(invitation.invitedAt)}
                      </p>
                      {invitation.message && (
                        <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">
                          {invitation.message}
                        </p>
                      )}
                      <p className="mt-2 text-xs text-slate-500">
                        Expires {formatDateTime(invitation.expiresAt)}
                        {invitation.acceptedAt
                          ? ` · Accepted ${formatDateTime(invitation.acceptedAt)}`
                          : ""}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${
                        invitation.status === "pending"
                          ? "bg-amber-100 text-amber-900"
                          : invitation.status === "accepted"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {invitation.status}
                    </span>
                  </div>
                  {invitation.status === "pending" && (
                    <div className="mt-3 flex flex-wrap gap-3">
                      {canInvite && (
                        <button
                          type="button"
                          onClick={() => void retryDelivery(invitation)}
                          disabled={busyAction === `retry:${invitation.id}`}
                          className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-60"
                        >
                          {busyAction === `retry:${invitation.id}`
                            ? "Sending..."
                            : "Retry email / refresh link"}
                        </button>
                      )}
                      {canInvite && (
                        <button
                          type="button"
                          onClick={() => void revokeInvitation(invitation)}
                          disabled={busyAction === `revoke:${invitation.id}`}
                          className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                        >
                          {busyAction === `revoke:${invitation.id}`
                            ? "Revoking..."
                            : "Revoke"}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

    </div>
  );
}
