import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import { canModifyTrip, getUtcStartOfToday } from "@/lib/trip-lifecycle";
import { getTripStatus, parseTripValues } from "@/lib/trip-validation";
import ExpenseModel from "@/models/Expense";
import ExpenseSplitModel from "@/models/ExpenseSplit";
import SettlementModel from "@/models/Settlement";
import TripModel from "@/models/Trip";
import TripMemberModel from "@/models/TripMember";
import UserModel from "@/models/User";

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

function serializeTrip(trip: {
  _id: mongoose.Types.ObjectId;
  name: string;
  location: string;
  description?: string;
  startDate: Date;
  endDate: Date;
  currency: string;
  status: "upcoming" | "ongoing" | "completed" | "cancelled";
  archivedAt?: Date | null;
  createdBy?: mongoose.Types.ObjectId;
}, userId: string, timeZone?: string) {
  const startDate = trip.startDate.toISOString().slice(0, 10);
  const endDate = trip.endDate.toISOString().slice(0, 10);
  return {
    id: trip._id.toString(),
    name: trip.name,
    destination: trip.location,
    description: trip.description ?? "",
    startDate,
    endDate,
    currency: trip.currency,
    status: getTripStatus(startDate, endDate, new Date(), trip.status, timeZone),
    isCreator: trip.createdBy?.toString() === userId,
    archived: Boolean(trip.archivedAt),
  };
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
    const membership = await TripMemberModel.findOne({
      trip: tripId,
      user: sessionUser.id,
      status: "active",
    })
      .select("role canAddExpenses")
      .lean()
      .exec();
    if (!membership) {
      return jsonResponse({ error: "Trip not found." }, 404);
    }

    const trip = await TripModel.findById(tripId)
      .select(
        "name location description startDate endDate currency createdBy status archivedAt",
      )
      .lean()
      .exec();
    if (!trip) {
      return jsonResponse({ error: "Trip not found." }, 404);
    }

    const creator = await UserModel.findById(trip.createdBy)
      .select("name")
      .lean()
      .exec();

    return jsonResponse({
      trip: {
        ...serializeTrip(
          trip,
          sessionUser.id,
          _request.headers.get("x-time-zone") ?? undefined,
        ),
        role: membership.role,
        canAddExpenses: membership.canAddExpenses ?? false,
        creator: { name: creator?.name ?? "Trip creator" },
      },
    });
  } catch (error) {
    console.error("Trip details could not be loaded.", error);
    return jsonResponse(
      { error: "We could not load this trip right now." },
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
    return jsonResponse({ error: "Submit valid trip details." }, 400);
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
        { error: "Only trip admins can edit trip details." },
        403,
      );
    }

    const existingTrip = await TripModel.findOne({
      _id: tripId,
      ...ACTIVE_TRIP_FILTER,
    })
      .select("currency status startDate endDate archivedAt")
      .exec();
    if (!existingTrip) {
      return jsonResponse({ error: "Trip not found." }, 404);
    }
    if (existingTrip.status === "cancelled") {
      return jsonResponse(
        { error: "Cancelled trips cannot be edited." },
        409,
      );
    }
    if (
      !canModifyTrip(
        existingTrip.status,
        existingTrip.archivedAt,
        existingTrip.endDate,
      )
    ) {
      return jsonResponse(
        { error: "Completed trips cannot be edited." },
        409,
      );
    }

    const parsed = parseTripValues(body, {
      mode: "edit",
      timeZone: request.headers.get("x-time-zone") ?? undefined,
      previous: {
        startDate: existingTrip.startDate.toISOString().slice(0, 10),
        endDate: existingTrip.endDate.toISOString().slice(0, 10),
      },
    });
    if ("error" in parsed) {
      return jsonResponse(
        { error: parsed.error, ...(parsed.field ? { field: parsed.field } : {}) },
        400,
      );
    }

    if (parsed.values.currency !== existingTrip.currency) {
      const [expense, split, settlement] = await Promise.all([
        ExpenseModel.exists({ trip: tripId }),
        ExpenseSplitModel.exists({ trip: tripId }),
        SettlementModel.exists({ trip: tripId }),
      ]);
      if (expense || split || settlement) {
        return jsonResponse(
          {
            error:
              "Currency cannot be changed after financial records exist for this trip.",
          },
          409,
        );
      }
    }

    const trip = await TripModel.findOneAndUpdate(
      {
        _id: tripId,
        status: { $nin: ["cancelled", "completed"] },
        endDate: { $gte: getUtcStartOfToday() },
        ...ACTIVE_TRIP_FILTER,
      },
      {
        $set: {
          name: parsed.values.name,
          location: parsed.values.destination,
          description: parsed.values.description,
          startDate: new Date(`${parsed.values.startDate}T00:00:00.000Z`),
          endDate: new Date(`${parsed.values.endDate}T00:00:00.000Z`),
          currency: parsed.values.currency,
        },
      },
      { new: true, runValidators: true },
    )
      .select("name location description startDate endDate currency status archivedAt createdBy")
      .exec();

    if (!trip) {
      return jsonResponse({ error: "Trip not found." }, 404);
    }

    return jsonResponse({
      trip: {
        ...serializeTrip(
          trip,
          sessionUser.id,
          request.headers.get("x-time-zone") ?? undefined,
        ),
        role: "admin",
      },
    });
  } catch (error) {
    console.error("Trip could not be updated.", error);
    return jsonResponse(
      { error: "We could not update this trip right now." },
      500,
    );
  }
}

export async function DELETE(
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
    const trip = await TripModel.findOneAndUpdate(
      { _id: tripId, ...ACTIVE_TRIP_FILTER },
      { $set: { archivedAt: new Date() } },
      { new: true },
    )
      .select("_id")
      .exec();
    if (!trip) {
      return jsonResponse({ error: "Trip not found." }, 404);
    }

    return jsonResponse({ archived: true });
  } catch (error) {
    console.error("Trip could not be archived.", error);
    return jsonResponse(
      { error: "We could not archive this trip right now." },
      500,
    );
  }
}
