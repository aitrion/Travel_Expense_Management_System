import "server-only";

import { createHash, randomBytes } from "node:crypto";
import type mongoose from "mongoose";
import { sendEmail } from "@/lib/email";
import TripModel from "@/models/Trip";
import TripMemberModel from "@/models/TripMember";

export const INVITATION_VALIDITY_MS = 7 * 24 * 60 * 60 * 1000;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVITATION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const ACTIVE_TRIP_FILTER = {
  archivedAt: null,
  status: { $nin: ["cancelled", "completed"] },
};

export function normalizeInvitationEmail(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_PATTERN.test(email) ? email : null;
}

export function isInvitationToken(value: string): boolean {
  return INVITATION_TOKEN_PATTERN.test(value);
}

export function createInvitationToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInvitationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

export async function getTripAdminContext(tripId: string, userId: string) {
  const [trip, membership] = await Promise.all([
    TripModel.findById(tripId)
      .select("name location startDate endDate status archivedAt createdBy")
      .lean()
      .exec(),
    TripMemberModel.findOne({
      trip: tripId,
      user: userId,
      status: "active",
    })
      .select("role")
      .lean()
      .exec(),
  ]);

  if (!trip || !membership) {
    return null;
  }

  return {
    trip,
    membership,
    isAdmin:
      membership.role === "admin" || trip.createdBy.toString() === userId,
  };
}

export function buildInvitationUrl(token: string): string {
  const configuredBaseUrl = process.env.NEXTAUTH_URL?.trim();
  if (!configuredBaseUrl) {
    throw new Error("Invitation base URL is not configured.");
  }

  try {
    const baseUrl = new URL(configuredBaseUrl);
    if (
      (baseUrl.protocol !== "http:" && baseUrl.protocol !== "https:") ||
      baseUrl.username ||
      baseUrl.password
    ) {
      throw new Error("Invalid invitation base URL.");
    }

    baseUrl.search = "";
    baseUrl.hash = "";
    return new URL(
      `/invitations/accept/${encodeURIComponent(token)}`,
      baseUrl,
    ).toString();
  } catch {
    throw new Error("Invitation base URL is invalid.");
  }
}

export function isJoinableTrip(
  trip: {
    archivedAt?: Date | null;
    status: string;
    endDate: Date;
  },
  now = new Date(),
): boolean {
  if (
    trip.archivedAt ||
    trip.status === "cancelled" ||
    trip.status === "completed"
  ) {
    return false;
  }

  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  return trip.endDate.getTime() >= today;
}

export async function lockJoinableTrip(
  tripId: string,
  session: mongoose.ClientSession,
  now = new Date(),
) {
  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  return TripModel.findOneAndUpdate(
    {
      _id: tripId,
      ...ACTIVE_TRIP_FILTER,
      endDate: { $gte: today },
    },
    { $inc: { __v: 1 } },
    { new: true, session, timestamps: false },
  )
    .select("name location endDate status archivedAt createdBy")
    .exec();
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

export async function sendTripInvitationEmail(input: {
  email: string;
  tripName: string;
  destination: string;
  inviterName: string;
  message?: string;
  invitationUrl: string;
  expiresAt: Date;
}): Promise<void> {
  const expiryDate = new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(input.expiresAt);
  const tripName = escapeHtml(input.tripName);
  const destination = escapeHtml(input.destination);
  const inviterName = escapeHtml(input.inviterName);
  const message = input.message ? escapeHtml(input.message) : "";
  const invitationUrl = escapeHtml(input.invitationUrl);

  const messageHtml = message
    ? `<div style="margin:24px 0;padding:16px;background:#f8fafc;border-left:3px solid #6366f1;border-radius:8px;white-space:pre-wrap;color:#334155">${message}</div>`
    : "";
  const messageText = input.message ? `\nMessage: ${input.message}\n` : "";

  await sendEmail({
    to: input.email,
    subject: `You're invited to join ${input.tripName}`,
    html: `
      <div style="background:#f8fafc;padding:40px 16px;font-family:Arial,sans-serif;color:#0f172a">
        <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:36px">
          <p style="margin:0 0 8px;color:#4338ca;font-size:12px;font-weight:700;letter-spacing:1px">TRAVEL EXPENSES</p>
          <h1 style="margin:0 0 16px;font-size:24px">You're invited to a trip</h1>
          <p style="margin:0;color:#475569;line-height:1.6">${inviterName} invited you to join <strong>${tripName}</strong> in ${destination}.</p>
          ${messageHtml}
          <p style="margin:24px 0;color:#475569;line-height:1.6">Accept the invitation to join the trip as a member.</p>
          <p style="margin:28px 0">
            <a href="${invitationUrl}" style="display:inline-block;padding:12px 20px;background:#4f46e5;border-radius:8px;color:#ffffff;font-weight:700;text-decoration:none">View invitation</a>
          </p>
          <p style="margin:0;color:#64748b;font-size:13px">This invitation expires on ${expiryDate} (UTC).</p>
          <p style="margin:20px 0 0;color:#94a3b8;font-size:12px">If you were not expecting this invitation, you can ignore this email.</p>
        </div>
      </div>
    `,
    text: `${input.inviterName} invited you to join "${input.tripName}" in ${input.destination}.\n${messageText}\nAccept the invitation: ${input.invitationUrl}\nThis invitation expires on ${expiryDate} (UTC).`,
  });
}
