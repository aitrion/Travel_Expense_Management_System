import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import {
  getTripMemberPaymentVisibility,
  isTripPaymentVisibility,
} from "@/lib/trip-payment-privacy";
import { getUtcStartOfToday } from "@/lib/trip-lifecycle";
import TripMemberModel from "@/models/TripMember";
import TripModel from "@/models/Trip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };
const ACTIVE_TRIP_FILTER = {
  $or: [{ archivedAt: null }, { archivedAt: { $exists: false } }],
};

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

function isObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
}

async function getActiveMembership(tripId: string, userId: string) {
  const membership = await TripMemberModel.findOne({
    trip: tripId,
    user: userId,
    status: "active",
  })
    .select("_id user paymentVisibility")
    .exec();
  if (!membership) {
    return null;
  }

  const trip = await TripModel.findOne({
    _id: tripId,
    status: { $ne: "cancelled" },
    ...ACTIVE_TRIP_FILTER,
  })
    .select("_id")
    .lean()
    .exec();

  return trip ? membership : null;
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
    const membership = await getActiveMembership(tripId, sessionUser.id);
    if (!membership) {
      return jsonResponse({ error: "Trip not found." }, 404);
    }

    const visibility = await getTripMemberPaymentVisibility(membership);
    if (!visibility) {
      return jsonResponse({ error: "Trip membership is no longer active." }, 404);
    }

    return jsonResponse({ visibility });
  } catch (error) {
    console.error("Trip payment privacy could not be loaded.", error);
    return jsonResponse(
      { error: "We could not load your payment privacy setting right now." },
      500,
    );
  }
}

export async function PATCH(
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
    return jsonResponse({ error: "Choose a valid payment privacy setting." }, 400);
  }

  if (
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body) ||
    Object.keys(body).length !== 1 ||
    !("visibility" in body) ||
    !isTripPaymentVisibility(body.visibility)
  ) {
    return jsonResponse({ error: "Choose a valid payment privacy setting." }, 400);
  }

  try {
    await connectToDatabase();
    const membership = await getActiveMembership(tripId, sessionUser.id);
    if (!membership) {
      return jsonResponse({ error: "Trip not found." }, 404);
    }

    const session = await mongoose.startSession();
    let updateOutcome: "updated" | "trip-closed" | "membership-closed" =
      "trip-closed";
    let updatedVisibility: string | undefined;
    try {
      await session.withTransaction(async () => {
        updateOutcome = "trip-closed";
        const activeTrip = await TripModel.findOneAndUpdate(
          {
            _id: tripId,
            status: { $nin: ["cancelled", "completed"] },
            endDate: { $gte: getUtcStartOfToday() },
            ...ACTIVE_TRIP_FILTER,
          },
          { $inc: { __v: 1 } },
          { new: true, session, timestamps: false },
        )
          .select("_id")
          .exec();
        if (!activeTrip) return;

        const updated = await TripMemberModel.findOneAndUpdate(
          {
            _id: membership._id,
            trip: tripId,
            user: sessionUser.id,
            status: "active",
          },
          { $set: { paymentVisibility: body.visibility } },
          { new: true, runValidators: true, session },
        )
          .select("paymentVisibility")
          .lean()
          .exec();
        if (!updated || !isTripPaymentVisibility(updated.paymentVisibility)) {
          updateOutcome = "membership-closed";
          return;
        }
        updatedVisibility = updated.paymentVisibility;
        updateOutcome = "updated";
      });
    } finally {
      await session.endSession();
    }

    if (updateOutcome === "trip-closed") {
      return jsonResponse(
        { error: "Payment privacy cannot be changed for a completed trip." },
        409,
      );
    }
    if (updateOutcome !== "updated" || !updatedVisibility) {
      return jsonResponse({ error: "Trip membership is no longer active." }, 404);
    }

    return jsonResponse({ visibility: updatedVisibility });
  } catch (error) {
    console.error("Trip payment privacy could not be updated.", error);
    return jsonResponse(
      { error: "We could not save your payment privacy setting right now." },
      500,
    );
  }
}
