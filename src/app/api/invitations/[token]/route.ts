import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import {
  hashInvitationToken,
  isInvitationToken,
  isJoinableTrip,
  lockJoinableTrip,
} from "@/lib/trip-invitations";
import InvitationModel from "@/models/Invitation";
import TripModel from "@/models/Trip";
import TripMemberModel from "@/models/TripMember";
import UserModel from "@/models/User";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

function isObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!isInvitationToken(token)) {
    return jsonResponse({ error: "Invitation not found." }, 404);
  }

  try {
    await connectToDatabase();
    const now = new Date();
    const invitation = await InvitationModel.findOne({
      tokenHash: hashInvitationToken(token),
    })
      .select("trip email invitedBy status expiresAt acceptedAt")
      .lean()
      .exec();
    if (!invitation) {
      return jsonResponse({ error: "Invitation not found." }, 404);
    }

    let status = invitation.status;
    if (
      status === "pending" &&
      (!invitation.email || invitation.expiresAt <= now)
    ) {
      await InvitationModel.updateOne(
        {
          _id: invitation._id,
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
      status = "expired";
    }

    const trip = await TripModel.findById(invitation.trip)
      .select("name location startDate endDate status archivedAt")
      .lean()
      .exec();
    const inviter = await UserModel.findById(invitation.invitedBy)
      .select("name")
      .lean()
      .exec();

    if (!trip) {
      return jsonResponse({ error: "Invitation not found." }, 404);
    }

    return jsonResponse({
      invitation: {
        email: invitation.email,
        status:
          status === "pending" && !isJoinableTrip(trip, now)
            ? "unavailable"
            : status,
        expiresAt: invitation.expiresAt.toISOString(),
        acceptedAt: invitation.acceptedAt?.toISOString() ?? null,
      },
      trip: {
        name: trip.name,
        destination: trip.location,
        startDate: trip.startDate.toISOString().slice(0, 10),
        endDate: trip.endDate.toISOString().slice(0, 10),
      },
      inviterName: inviter?.name ?? "A trip admin",
    });
  } catch {
    console.error("Invitation could not be loaded.");
    return jsonResponse(
      { error: "We could not load this invitation right now." },
      500,
    );
  }
}

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const { token } = await params;
  if (!isInvitationToken(token) || !isObjectId(sessionUser.id)) {
    return jsonResponse({ error: "Invitation not found." }, 404);
  }

  let dbSession: mongoose.ClientSession | undefined;
  let outcome: string = "invalid";
  let tripId: string | undefined;

  try {
    await connectToDatabase();
    dbSession = await mongoose.startSession();
    const activeSession = dbSession;
    const now = new Date();

    await activeSession.withTransaction(async () => {
      outcome = "invalid";
      tripId = undefined;

      const invitation = await InvitationModel.findOne({
        tokenHash: hashInvitationToken(token),
      })
        .select("trip email status expiresAt")
        .session(activeSession)
        .exec();
      if (!invitation) {
        return;
      }

      if (invitation.status !== "pending") {
        outcome = "inactive";
        return;
      }
      if (!invitation.email || invitation.expiresAt <= now) {
        await InvitationModel.updateOne(
          {
            _id: invitation._id,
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
        outcome = "expired";
        return;
      }

      const user = await UserModel.findById(sessionUser.id)
        .select("email isEmailVerified paymentVisibility")
        .session(activeSession)
        .exec();
      if (!user || !user.isEmailVerified) {
        outcome = "invalid";
        return;
      }
      if (user.email.trim().toLowerCase() !== invitation.email) {
        outcome = "wrong-email";
        return;
      }

      const joinableTrip = await lockJoinableTrip(
        invitation.trip.toString(),
        activeSession,
        now,
      );
      if (!joinableTrip) {
        outcome = "inactive";
        return;
      }

      const existingMembership = await TripMemberModel.findOne({
        trip: invitation.trip,
        user: user._id,
      })
        .select("status")
        .session(activeSession)
        .exec();
      if (existingMembership?.status === "active") {
        outcome = "already-member";
        return;
      }

      const acceptedAt = new Date();
      if (invitation.expiresAt <= acceptedAt) {
        await InvitationModel.updateOne(
          {
            _id: invitation._id,
            status: "pending",
            expiresAt: { $lte: acceptedAt },
          },
          { $set: { status: "expired" } },
          { session: activeSession },
        ).exec();
        outcome = "expired";
        return;
      }

      const accepted = await InvitationModel.findOneAndUpdate(
        {
          _id: invitation._id,
          tokenHash: hashInvitationToken(token),
          status: "pending",
          expiresAt: { $gt: acceptedAt },
        },
        {
          $set: {
            status: "accepted",
            acceptedBy: user._id,
            acceptedAt,
          },
        },
        { new: true, session: activeSession },
      )
        .select("_id")
        .exec();
      if (!accepted) {
        outcome = "inactive";
        return;
      }

      const paymentVisibility =
        user.paymentVisibility === "private" ||
        user.paymentVisibility === "trip_members"
          ? user.paymentVisibility
          : "receiving_only";

      if (existingMembership) {
        const reactivatedMembership = await TripMemberModel.updateOne(
          {
            _id: existingMembership._id,
            trip: invitation.trip,
            user: user._id,
            status: "removed",
          },
          {
            $set: {
              role: "member",
              canAddExpenses: true,
              paymentVisibility,
              joinedAt: now,
              status: "active",
            },
          },
          { session: activeSession, runValidators: true },
        ).exec();
        if (reactivatedMembership.matchedCount !== 1) {
          throw new Error("Removed membership could not be reactivated.");
        }
      } else {
        await TripMemberModel.create(
          [
            {
              trip: invitation.trip,
              user: user._id,
              role: "member",
              canAddExpenses: true,
              paymentVisibility,
              joinedAt: now,
              status: "active",
            },
          ],
          { session: activeSession },
        );
      }

      outcome = "accepted";
      tripId = invitation.trip.toString();
    });

    if (outcome === "wrong-email") {
      return jsonResponse(
        { error: "Sign in with the email address this invitation was sent to." },
        403,
      );
    }
    if (outcome === "expired") {
      return jsonResponse({ error: "This invitation has expired." }, 410);
    }
    if (outcome === "inactive") {
      return jsonResponse(
        { error: "This invitation is no longer available." },
        409,
      );
    }
    if (outcome === "already-member") {
      return jsonResponse(
        { error: "You are already an active member of this trip." },
        409,
      );
    }
    if (outcome !== "accepted" || !tripId) {
      return jsonResponse({ error: "Invitation not found." }, 404);
    }

    return jsonResponse({ accepted: true, tripId });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    ) {
      return jsonResponse(
        { error: "This trip membership has already been created." },
        409,
      );
    }

    console.error("Invitation acceptance could not be completed.");
    return jsonResponse(
      { error: "We could not accept this invitation right now." },
      500,
    );
  } finally {
    await dbSession?.endSession();
  }
}
