import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import {
  buildInvitationUrl,
  createInvitationToken,
  getTripAdminContext,
  hashInvitationToken,
  isJoinableTrip,
  lockJoinableTrip,
  sendTripInvitationEmail,
} from "@/lib/trip-invitations";
import InvitationModel from "@/models/Invitation";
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

export async function POST(
  _request: Request,
  {
    params,
  }: { params: Promise<{ tripId: string; invitationId: string }> },
) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const { tripId, invitationId } = await params;
  if (
    !isObjectId(tripId) ||
    !isObjectId(invitationId) ||
    !isObjectId(sessionUser.id)
  ) {
    return jsonResponse({ error: "Invitation not found." }, 404);
  }

  try {
    await connectToDatabase();
    const context = await getTripAdminContext(tripId, sessionUser.id);
    if (!context) {
      return jsonResponse({ error: "Invitation not found." }, 404);
    }
    if (!context.isAdmin) {
      return jsonResponse(
        { error: "Only trip admins can retry invitation delivery." },
        403,
      );
    }
    if (!isJoinableTrip(context.trip)) {
      return jsonResponse(
        { error: "This trip is not accepting invitation changes." },
        409,
      );
    }

    const now = new Date();
    const invitation = await InvitationModel.findOne({
      _id: invitationId,
      trip: tripId,
      status: "pending",
      expiresAt: { $gt: now },
    })
      .select("email message expiresAt tokenHash")
      .lean()
      .exec();
    if (!invitation) {
      await InvitationModel.updateOne(
        {
          _id: invitationId,
          trip: tripId,
          status: "pending",
          expiresAt: { $lte: now },
        },
        { $set: { status: "expired" } },
      ).exec();
      return jsonResponse(
        { error: "This invitation is no longer pending." },
        409,
      );
    }
    if (!invitation.email) {
      await InvitationModel.updateOne(
        {
          _id: invitationId,
          trip: tripId,
          status: "pending",
        },
        { $set: { status: "expired" } },
      ).exec();
      return jsonResponse(
        { error: "This invitation is no longer valid." },
        409,
      );
    }

    const invitee = await UserModel.findOne({ email: invitation.email })
      .select("_id")
      .lean()
      .exec();
    if (
      invitee &&
      (await TripMemberModel.exists({
        trip: tripId,
        user: invitee._id,
        status: "active",
      }))
    ) {
      return jsonResponse(
        { error: "This person is already an active trip member." },
        409,
      );
    }

    const inviter = await UserModel.findById(sessionUser.id)
      .select("name")
      .lean()
      .exec();
    if (!inviter) {
      return jsonResponse({ error: "Trip admin not found." }, 404);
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

    const rotatedAt = new Date();
    const session = await mongoose.startSession();
    const rotationState: {
      rotated: {
        id: string;
        email: string;
        message: string;
        expiresAt: Date;
      } | null;
      joinable: boolean;
    } = { rotated: null, joinable: true };
    try {
      await session.withTransaction(async () => {
        rotationState.joinable = true;
        const trip = await lockJoinableTrip(tripId, session);
        if (!trip) {
          rotationState.joinable = false;
          return;
        }

        const updatedInvitation = await InvitationModel.findOneAndUpdate(
          {
            _id: invitationId,
            trip: tripId,
            status: "pending",
            expiresAt: { $gt: rotatedAt },
            tokenHash: invitation.tokenHash,
          },
          { $set: { tokenHash: hashInvitationToken(token) } },
          { new: true, session },
        )
          .select("_id email message expiresAt")
          .lean()
          .exec();
        if (updatedInvitation) {
          rotationState.rotated = {
            id: updatedInvitation._id.toString(),
            email: updatedInvitation.email,
            message: updatedInvitation.message ?? "",
            expiresAt: updatedInvitation.expiresAt,
          };
        }
      });
    } finally {
      await session.endSession();
    }

    if (!rotationState.joinable) {
      return jsonResponse(
        { error: "This trip is not accepting invitation changes." },
        409,
      );
    }
    const rotated = rotationState.rotated;
    if (!rotated) {
      return jsonResponse(
        { error: "This invitation changed. Reload the page and try again." },
        409,
      );
    }

    const result = {
      invitation: {
        id: rotated.id,
        email: rotated.email,
        status: "pending" as const,
        expiresAt: rotated.expiresAt.toISOString(),
      },
      invitationUrl,
    };

    try {
      await sendTripInvitationEmail({
        email: rotated.email,
        tripName: context.trip.name,
        destination: context.trip.location,
        inviterName: inviter.name,
        message: rotated.message,
        invitationUrl,
        expiresAt: rotated.expiresAt,
      });

      return jsonResponse({ ...result, emailSent: true });
    } catch {
      return jsonResponse(
        {
          ...result,
          emailSent: false,
          error:
            "The invitation remains pending, but its email could not be sent. Copy the new link or retry delivery.",
        },
        503,
      );
    }
  } catch {
    console.error("Trip invitation delivery could not be retried.");
    return jsonResponse(
      { error: "We could not retry invitation delivery right now." },
      500,
    );
  }
}
