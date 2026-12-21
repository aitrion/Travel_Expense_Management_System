import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import {
  getTripAdminContext,
  lockJoinableTrip,
} from "@/lib/trip-invitations";
import InvitationModel from "@/models/Invitation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

function isObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
}

export async function DELETE(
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
        { error: "Only trip admins can revoke invitations." },
        403,
      );
    }

    const now = new Date();
    const session = await mongoose.startSession();
    let revoked = false;
    let joinable = true;
    try {
      await session.withTransaction(async () => {
        const trip = await lockJoinableTrip(tripId, session);
        if (!trip) {
          joinable = false;
          return;
        }

        await InvitationModel.updateOne(
          {
            _id: invitationId,
            trip: tripId,
            status: "pending",
            expiresAt: { $lte: now },
          },
          { $set: { status: "expired" } },
          { session },
        ).exec();

        const updatedInvitation = await InvitationModel.findOneAndUpdate(
          {
            _id: invitationId,
            trip: tripId,
            status: "pending",
            expiresAt: { $gt: now },
          },
          { $set: { status: "revoked" } },
          { new: true, session },
        )
          .select("_id")
          .lean()
          .exec();
        revoked = Boolean(updatedInvitation);
      });
    } finally {
      await session.endSession();
    }

    if (!joinable) {
      return jsonResponse(
        { error: "Invitations cannot be changed for a completed trip." },
        409,
      );
    }
    if (!revoked) {
      return jsonResponse(
        { error: "This invitation is no longer pending." },
        409,
      );
    }

    return jsonResponse({ revoked: true });
  } catch {
    console.error("Trip invitation could not be revoked.");
    return jsonResponse(
      { error: "We could not revoke this invitation right now." },
      500,
    );
  }
}
