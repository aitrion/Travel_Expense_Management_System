import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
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
    const [trip, requesterMembership] = await Promise.all([
      TripModel.findById(tripId).select("createdBy").lean().exec(),
      TripMemberModel.exists({
        trip: tripId,
        user: sessionUser.id,
        status: "active",
      }),
    ]);
    if (!trip || !requesterMembership) {
      return jsonResponse({ error: "Trip not found." }, 404);
    }

    const memberships = await TripMemberModel.find({
      trip: tripId,
      status: "active",
    })
      .select("user role joinedAt status")
      .sort({ joinedAt: 1, _id: 1 })
      .lean()
      .exec();
    const users = await UserModel.find({
      _id: { $in: memberships.map((membership) => membership.user) },
    })
      .select("name email avatar")
      .lean()
      .exec();
    const usersById = new Map(
      users.map((user) => [user._id.toString(), user]),
    );

    return jsonResponse({
      members: memberships.flatMap((membership) => {
        const user = usersById.get(membership.user.toString());
        return user
          ? [
              {
                userId: user._id.toString(),
                name: user.name,
                email: user.email,
                avatar: user.avatar ?? null,
                role: membership.role,
                status: membership.status,
                joinedAt: membership.joinedAt.toISOString(),
                isCreator: trip.createdBy.toString() === user._id.toString(),
              },
            ]
          : [];
      }),
    });
  } catch {
    console.error("Trip members could not be loaded.");
    return jsonResponse(
      { error: "We could not load trip members right now." },
      500,
    );
  }
}
