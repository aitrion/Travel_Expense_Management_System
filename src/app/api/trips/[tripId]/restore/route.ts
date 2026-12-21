import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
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

  try {
    await connectToDatabase();
    const [trip, membership] = await Promise.all([
      TripModel.findById(tripId).select("createdBy archivedAt").lean().exec(),
      TripMemberModel.findOne({
        trip: tripId,
        user: sessionUser.id,
        status: "active",
      })
        .select("role")
        .lean()
        .exec(),
    ]);
    if (
      !trip ||
      (trip.createdBy.toString() !== sessionUser.id &&
        membership?.role !== "admin")
    ) {
      return jsonResponse({ error: "Trip not found." }, 404);
    }
    if (!trip.archivedAt) {
      return jsonResponse({ error: "This trip is not archived." }, 409);
    }

    const restoredTrip = await TripModel.findOneAndUpdate(
      { _id: tripId, archivedAt: { $ne: null } },
      { $set: { archivedAt: null } },
      { new: true },
    )
      .select("_id")
      .lean()
      .exec();
    if (!restoredTrip) {
      return jsonResponse({ error: "This trip is no longer archived." }, 409);
    }

    return jsonResponse({ restored: true });
  } catch (error) {
    console.error("Trip could not be restored.", error);
    return jsonResponse(
      { error: "We could not restore this trip right now." },
      500,
    );
  }
}
