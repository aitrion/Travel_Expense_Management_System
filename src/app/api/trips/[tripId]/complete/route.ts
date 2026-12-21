import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import { canCompleteTrip, getUtcStartOfToday } from "@/lib/trip-lifecycle";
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

export async function POST(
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

  let session: mongoose.ClientSession | undefined;
  const resultState: {
    outcome: "completed" | "not-found" | "forbidden" | "not-completable";
  } = { outcome: "not-found" };

  try {
    await connectToDatabase();
    session = await mongoose.startSession();
    const transactionSession = session;
    await transactionSession.withTransaction(async () => {
      resultState.outcome = "not-found";
      const trip = await TripModel.findById(tripId)
        .select("createdBy status archivedAt endDate")
        .session(transactionSession)
        .exec();
      const membership = await TripMemberModel.findOne({
        trip: tripId,
        user: sessionUser.id,
        status: "active",
      })
        .select("role")
        .session(transactionSession)
        .exec();
      if (!trip || !membership) return;

      const isAdmin =
        membership.role === "admin" ||
        trip.createdBy.toString() === sessionUser.id;
      if (!isAdmin) {
        resultState.outcome = "forbidden";
        return;
      }
      if (
        !canCompleteTrip(
          trip.status,
          trip.archivedAt,
          trip.endDate,
        )
      ) {
        resultState.outcome = "not-completable";
        return;
      }

      const completedTrip = await TripModel.findOneAndUpdate(
        {
          _id: tripId,
          status: { $nin: ["completed", "cancelled"] },
          archivedAt: null,
          endDate: { $gte: getUtcStartOfToday() },
        },
        {
          $set: { status: "completed" },
          $inc: { __v: 1 },
        },
        {
          new: true,
          runValidators: true,
          session: transactionSession,
        },
      )
        .select("status")
        .exec();
      resultState.outcome = completedTrip ? "completed" : "not-completable";
    });

    if (resultState.outcome === "forbidden") {
      return jsonResponse(
        { error: "Only the trip creator or an active trip admin can end this trip." },
        403,
      );
    }
    if (resultState.outcome === "not-completable") {
      return jsonResponse(
        { error: "This trip is already completed, cancelled, archived, or expired." },
        409,
      );
    }
    if (resultState.outcome !== "completed") {
      return jsonResponse({ error: "Trip not found." }, 404);
    }
    return jsonResponse({ status: "completed" });
  } catch {
    console.error("Trip could not be completed.");
    return jsonResponse(
      { error: "We could not end this trip right now." },
      500,
    );
  } finally {
    await session?.endSession();
  }
}
