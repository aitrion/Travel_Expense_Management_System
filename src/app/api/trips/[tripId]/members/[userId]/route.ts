import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import { getUtcStartOfToday } from "@/lib/trip-lifecycle";
import TripModel from "@/models/Trip";
import TripMemberModel from "@/models/TripMember";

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
  { params }: { params: Promise<{ tripId: string; userId: string }> },
) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const { tripId, userId } = await params;
  if (
    !isObjectId(tripId) ||
    !isObjectId(userId) ||
    !isObjectId(sessionUser.id)
  ) {
    return jsonResponse({ error: "Trip member not found." }, 404);
  }
  if (userId === sessionUser.id) {
    return jsonResponse(
      { error: "You cannot remove your own trip membership." },
      409,
    );
  }

  let dbSession: mongoose.ClientSession | undefined;
  let outcome: string = "not-found";

  try {
    await connectToDatabase();
    dbSession = await mongoose.startSession();
    const activeSession = dbSession;

    await activeSession.withTransaction(async () => {
      outcome = "not-found";
      const trip = await TripModel.findById(tripId)
        .select("createdBy")
        .session(activeSession)
        .exec();
      const adminMembership = await TripMemberModel.findOne({
        trip: tripId,
        user: sessionUser.id,
        status: "active",
      })
        .select("role")
        .session(activeSession)
        .exec();
      if (!trip || !adminMembership) {
        return;
      }
      if (
        adminMembership.role !== "admin" &&
        trip.createdBy.toString() !== sessionUser.id
      ) {
        outcome = "forbidden";
        return;
      }

      const currentTrip = await TripModel.findOneAndUpdate(
        {
          _id: tripId,
          status: { $ne: "completed" },
          endDate: { $gte: getUtcStartOfToday() },
        },
        { $inc: { __v: 1 } },
        { new: true, session: activeSession, timestamps: false },
      )
        .select("createdBy")
        .exec();
      if (!currentTrip) {
        return;
      }

      const targetMembership = await TripMemberModel.findOne({
        trip: tripId,
        user: userId,
        status: "active",
      })
        .select("role")
        .session(activeSession)
        .exec();
      if (!targetMembership) {
        return;
      }
      if (currentTrip.createdBy.toString() === userId) {
        outcome = "creator";
        return;
      }
      if (targetMembership.role === "admin") {
        const activeAdminCount = await TripMemberModel.countDocuments({
          trip: tripId,
          role: "admin",
          status: "active",
        }).session(activeSession);
        if (activeAdminCount <= 1) {
          outcome = "last-admin";
          return;
        }
      }

      const removed = await TripMemberModel.findOneAndUpdate(
        {
          _id: targetMembership._id,
          trip: tripId,
          user: userId,
          status: "active",
        },
        { $set: { status: "removed" } },
        { new: true, session: activeSession },
      )
        .select("_id")
        .exec();
      if (removed) {
        outcome = "removed";
      }
    });

    if (outcome === "forbidden") {
      return jsonResponse(
        { error: "Only trip admins can remove members." },
        403,
      );
    }
    if (outcome === "creator") {
      return jsonResponse(
        { error: "The trip creator cannot be removed." },
        409,
      );
    }
    if (outcome === "last-admin") {
      return jsonResponse(
        { error: "The last active trip admin cannot be removed." },
        409,
      );
    }
    if (outcome !== "removed") {
      return jsonResponse({ error: "Trip member not found." }, 404);
    }

    return jsonResponse({ removed: true });
  } catch {
    console.error("Trip member could not be removed.");
    return jsonResponse(
      { error: "We could not remove this trip member right now." },
      500,
    );
  } finally {
    await dbSession?.endSession();
  }
}
