import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import {
  buildInvitationUrl,
  createInvitationToken,
  getTripAdminContext,
  hashInvitationToken,
  isDuplicateKeyError,
  INVITATION_VALIDITY_MS,
  lockJoinableTrip,
  normalizeInvitationEmail,
  sendTripInvitationEmail,
} from "@/lib/trip-invitations";
import { isRecord } from "@/lib/trip-validation";
import InvitationModel from "@/models/Invitation";
import TripModel from "@/models/Trip";
import TripMemberModel from "@/models/TripMember";
import UserModel from "@/models/User";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

function isObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ tripId: string }> },
) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const { tripId } = await params;
  if (!isObjectId(tripId) || !isObjectId(sessionUser.id)) {
    return jsonResponse({ error: "Trip not found." }, 404);
  }

  try {
    await connectToDatabase();
    const context = await getTripAdminContext(tripId, sessionUser.id);
    if (!context) {
      return jsonResponse({ error: "Trip not found." }, 404);
    }
    if (!context.isAdmin) {
      return jsonResponse(
        { error: "Only trip admins can view invitations." },
        403,
      );
    }

    const now = new Date();
    await InvitationModel.updateMany(
      {
        trip: tripId,
        status: "pending",
        $or: [
          { expiresAt: { $lte: now } },
          { email: { $exists: false } },
          { email: null },
          { email: "" },
        ],
      },
      { $set: { status: "expired" } },
    ).exec();

    const invitations = await InvitationModel.find({ trip: tripId })
      .select("email message status invitedBy expiresAt acceptedAt createdAt")
      .sort({ createdAt: -1, _id: -1 })
      .lean()
      .exec();
    const inviterIds = [...new Set(invitations.map((item) => item.invitedBy))];
    const inviters = await UserModel.find({ _id: { $in: inviterIds } })
      .select("name")
      .lean()
      .exec();
    const inviterNames = new Map(
      inviters.map((inviter) => [inviter._id.toString(), inviter.name]),
    );

    return jsonResponse({
      invitations: invitations.map((invitation) => ({
        id: invitation._id.toString(),
        email: invitation.email || "Unavailable legacy invitation",
        message: invitation.message ?? "",
        status: invitation.status,
        inviterName:
          inviterNames.get(invitation.invitedBy.toString()) ?? "Trip admin",
        expiresAt: invitation.expiresAt.toISOString(),
        acceptedAt: invitation.acceptedAt?.toISOString() ?? null,
        invitedAt: invitation.createdAt.toISOString(),
      })),
    });
  } catch {
    console.error("Trip invitations could not be loaded.");
    return jsonResponse(
      { error: "We could not load trip invitations right now." },
      500,
    );
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ tripId: string }> },
) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const { tripId } = await params;
  if (!isObjectId(tripId) || !isObjectId(sessionUser.id)) {
    return jsonResponse({ error: "Trip not found." }, 404);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Submit a valid invitation." }, 400);
  }

  if (
    !isRecord(body) ||
    Object.keys(body).some((key) => key !== "email" && key !== "message")
  ) {
    return jsonResponse({ error: "Submit a valid invitation." }, 400);
  }

  const email = normalizeInvitationEmail(body.email);
  const message =
    body.message === undefined || body.message === null
      ? ""
      : typeof body.message === "string"
        ? body.message.trim()
        : null;
  if (
    !email ||
    message === null ||
    message.length > 500 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(message)
  ) {
    return jsonResponse(
      { error: "Enter a valid email address and optional message." },
      400,
    );
  }

  const token = createInvitationToken();
  let invitationUrl: string;
  try {
    invitationUrl = buildInvitationUrl(token);
  } catch {
    return jsonResponse(
      { error: "Invitations are temporarily unavailable." },
      503,
    );
  }

  let dbSession: mongoose.ClientSession | undefined;
  let outcome:
    | "created"
    | "not-found"
    | "forbidden"
    | "not-joinable"
    | "active-member"
    | "duplicate" = "not-found";
  let createdInvitation:
    | {
        id: string;
        email: string;
        message: string;
        expiresAt: Date;
        createdAt: Date;
        tripName: string;
        destination: string;
        inviterName: string;
      }
    | undefined;

  try {
    await connectToDatabase();
    dbSession = await mongoose.startSession();
    const now = new Date();
    const activeSession = dbSession;

    await activeSession.withTransaction(async () => {
      outcome = "not-found";
      createdInvitation = undefined;

      const trip = await TripModel.findById(tripId)
        .select("createdBy")
        .session(activeSession)
        .lean()
        .exec();
      const membership = await TripMemberModel.findOne({
        trip: tripId,
        user: sessionUser.id,
        status: "active",
      })
        .select("role")
        .session(activeSession)
        .lean()
        .exec();
      const inviter = await UserModel.findById(sessionUser.id)
        .select("name")
        .session(activeSession)
        .lean()
        .exec();

      if (!trip || !membership || !inviter) {
        return;
      }
      if (
        membership.role !== "admin" &&
        trip.createdBy.toString() !== sessionUser.id
      ) {
        outcome = "forbidden";
        return;
      }

      const joinableTrip = await lockJoinableTrip(
        tripId,
        activeSession,
        now,
      );
      if (!joinableTrip) {
        outcome = "not-joinable";
        return;
      }

      const invitee = await UserModel.findOne({ email })
        .select("_id")
        .session(activeSession)
        .lean()
        .exec();
      if (
        invitee &&
        (await TripMemberModel.exists({
          trip: tripId,
          user: invitee._id,
          status: "active",
        }).session(activeSession))
      ) {
        outcome = "active-member";
        return;
      }

      await InvitationModel.updateMany(
        {
          trip: tripId,
          status: "pending",
          $or: [
            { expiresAt: { $lte: now } },
            { email: { $exists: false } },
            { email: null },
            { email: "" },
          ],
        },
        { $set: { status: "expired" } },
        { session: activeSession },
      ).exec();

      const pendingInvitation = await InvitationModel.exists({
        trip: tripId,
        email,
        status: "pending",
      }).session(activeSession);
      if (pendingInvitation) {
        outcome = "duplicate";
        return;
      }

      const expiresAt = new Date(now.getTime() + INVITATION_VALIDITY_MS);
      const [invitation] = await InvitationModel.create(
        [
          {
            trip: tripId,
            invitedBy: sessionUser.id,
            email,
            message,
            tokenHash: hashInvitationToken(token),
            expiresAt,
            status: "pending",
          },
        ],
        { session: activeSession },
      );

      createdInvitation = {
        id: invitation._id.toString(),
        email,
        message,
        expiresAt,
        createdAt: invitation.createdAt,
        tripName: joinableTrip.name,
        destination: joinableTrip.location,
        inviterName: inviter.name,
      };
      outcome = "created";
    });

    if (outcome === "not-found") {
      return jsonResponse({ error: "Trip not found." }, 404);
    }
    if (outcome === "forbidden") {
      return jsonResponse(
        { error: "Only trip admins can invite members." },
        403,
      );
    }
    if (outcome === "not-joinable") {
      return jsonResponse(
        { error: "This trip is not accepting invitations." },
        409,
      );
    }
    if (outcome === "active-member") {
      return jsonResponse(
        { error: "This person is already an active trip member." },
        409,
      );
    }
    if (outcome === "duplicate") {
      return jsonResponse(
        { error: "A pending invitation already exists for this email." },
        409,
      );
    }
    if (!createdInvitation) {
      return jsonResponse(
        { error: "We could not create this invitation right now." },
        500,
      );
    }

    const invitationDetails = {
      id: createdInvitation.id,
      email: createdInvitation.email,
      status: "pending" as const,
      expiresAt: createdInvitation.expiresAt.toISOString(),
      invitedAt: createdInvitation.createdAt.toISOString(),
    };

    try {
      await sendTripInvitationEmail({
        email,
        tripName: createdInvitation.tripName,
        destination: createdInvitation.destination,
        inviterName: createdInvitation.inviterName,
        message,
        invitationUrl,
        expiresAt: createdInvitation.expiresAt,
      });

      return jsonResponse(
        {
          invitation: invitationDetails,
          invitationUrl,
          emailSent: true,
        },
        201,
      );
    } catch {
      return jsonResponse(
        {
          invitation: invitationDetails,
          invitationUrl,
          emailSent: false,
          error:
            "The invitation is saved, but its email could not be sent. Copy the link or retry delivery.",
        },
        503,
      );
    }
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return jsonResponse(
        { error: "A pending invitation already exists for this email." },
        409,
      );
    }

    console.error("Trip invitation could not be created.");
    return jsonResponse(
      { error: "We could not create this invitation right now." },
      500,
    );
  } finally {
    await dbSession?.endSession();
  }
}
