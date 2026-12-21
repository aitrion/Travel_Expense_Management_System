import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import { getTripStatus, parseTripValues } from "@/lib/trip-validation";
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

export async function GET(request: Request) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }
  if (!isObjectId(sessionUser.id)) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  try {
    await connectToDatabase();
    const memberships = await TripMemberModel.find({
      user: sessionUser.id,
      status: "active",
    })
      .select("trip role")
      .lean()
      .exec();

    if (memberships.length === 0) {
      return jsonResponse({ trips: [], archivedTrips: [] });
    }

    const trips = await TripModel.find({
      _id: { $in: memberships.map((membership) => membership.trip) },
    })
      .select(
        "name location description startDate endDate currency status archivedAt createdBy",
      )
      .sort({ startDate: 1, _id: 1 })
      .lean()
      .exec();
    const roles = new Map(
      memberships.map((membership) => [
        membership.trip.toString(),
        membership.role,
      ]),
    );

    const activeTrips = [];
    const archivedTrips = [];
    for (const trip of trips) {
      const startDate = trip.startDate.toISOString().slice(0, 10);
      const endDate = trip.endDate.toISOString().slice(0, 10);
      const summary = {
        id: trip._id.toString(),
        name: trip.name,
        destination: trip.location,
        description: trip.description ?? "",
        startDate,
        endDate,
        currency: trip.currency,
        status: getTripStatus(
          startDate,
          endDate,
          new Date(),
          trip.status,
          request.headers.get("x-time-zone") ?? undefined,
        ),
        role: roles.get(trip._id.toString()),
        isCreator: trip.createdBy.toString() === sessionUser.id,
        archived: Boolean(trip.archivedAt),
      };
      if (trip.archivedAt) {
        archivedTrips.push(summary);
      } else {
        activeTrips.push(summary);
      }
    }

    return jsonResponse({ trips: activeTrips, archivedTrips });
  } catch (error) {
    console.error("Trips could not be loaded.", error);
    return jsonResponse(
      { error: "We could not load your trips right now." },
      500,
    );
  }
}

export async function POST(request: Request) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }
  if (!isObjectId(sessionUser.id)) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Submit valid trip details." }, 400);
  }

  const parsed = parseTripValues(body, {
    mode: "create",
    timeZone: request.headers.get("x-time-zone") ?? undefined,
  });
  if ("error" in parsed) {
    return jsonResponse(
      { error: parsed.error, ...(parsed.field ? { field: parsed.field } : {}) },
      400,
    );
  }

  let session: mongoose.ClientSession | undefined;
  try {
    await connectToDatabase();
    const creator = await UserModel.findById(sessionUser.id)
      .select("paymentVisibility")
      .lean()
      .exec();
    if (!creator) {
      return jsonResponse({ error: "Profile not found." }, 404);
    }

    session = await mongoose.startSession();
    let createdTrip:
      | {
          _id: mongoose.Types.ObjectId;
          name: string;
          location: string;
          description?: string;
          startDate: Date;
          endDate: Date;
          currency: string;
        }
      | undefined;

    await session.withTransaction(async () => {
      const [trip] = await TripModel.create(
        [
          {
            name: parsed.values.name,
            location: parsed.values.destination,
            description: parsed.values.description,
            startDate: new Date(`${parsed.values.startDate}T00:00:00.000Z`),
            endDate: new Date(`${parsed.values.endDate}T00:00:00.000Z`),
            currency: parsed.values.currency,
            createdBy: new mongoose.Types.ObjectId(sessionUser.id),
          },
        ],
        { session },
      );

      await TripMemberModel.create(
        [
          {
            trip: trip._id,
            user: new mongoose.Types.ObjectId(sessionUser.id),
            role: "admin",
            status: "active",
            paymentVisibility:
              creator.paymentVisibility === "private" ||
              creator.paymentVisibility === "trip_members"
                ? creator.paymentVisibility
                : "receiving_only",
          },
        ],
        { session },
      );
      createdTrip = trip;
    });

    if (!createdTrip) {
      throw new Error("Trip transaction completed without creating a trip.");
    }

    const startDate = createdTrip.startDate.toISOString().slice(0, 10);
    const endDate = createdTrip.endDate.toISOString().slice(0, 10);
    return jsonResponse(
      {
        trip: {
          id: createdTrip._id.toString(),
          name: createdTrip.name,
          destination: createdTrip.location,
          description: createdTrip.description ?? "",
          startDate,
          endDate,
          currency: createdTrip.currency,
          status: getTripStatus(
            startDate,
            endDate,
            new Date(),
            undefined,
            request.headers.get("x-time-zone") ?? undefined,
          ),
          role: "admin",
          isCreator: true,
          archived: false,
        },
      },
      201,
    );
  } catch (error) {
    console.error("Trip could not be created.", error);
    return jsonResponse(
      { error: "We could not create your trip right now." },
      500,
    );
  } finally {
    await session?.endSession();
  }
}
