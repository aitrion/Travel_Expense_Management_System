import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import { getUtcStartOfToday } from "@/lib/trip-lifecycle";
import TripModel from "@/models/Trip";
import TripMemberModel from "@/models/TripMember";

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

  try {
    await connectToDatabase();
    const membership = await TripMemberModel.findOne({
      trip: tripId,
      user: sessionUser.id,
      status: "active",
    })
      .select("role")
      .lean()
      .exec();
    if (!membership) {
      return jsonResponse({ error: "Trip not found." }, 404);
    }
    if (membership.role !== "admin") {
      return jsonResponse(
        { error: "Only trip admins can cancel a trip." },
        403,
      );
    }

    const trip = await TripModel.findOneAndUpdate(
      {
        _id: tripId,
        status: { $nin: ["cancelled", "completed"] },
        endDate: { $gte: getUtcStartOfToday() },
        ...ACTIVE_TRIP_FILTER,
      },
      { $set: { status: "cancelled" } },
      { new: true, runValidators: true },
    )
      .select("status")
      .exec();

    if (!trip) {
      return jsonResponse(
        { error: "Trip not found or it can no longer be cancelled." },
        409,
      );
    }

    return jsonResponse({ status: "cancelled" });
  } catch (error) {
    console.error("Trip could not be cancelled.", error);
    return jsonResponse(
      { error: "We could not cancel this trip right now." },
      500,
    );
  }
}
