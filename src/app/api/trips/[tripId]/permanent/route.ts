import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import { canPermanentlyDeleteTrip } from "@/lib/trip-lifecycle";
import ExpenseModel from "@/models/Expense";
import ExpenseSplitModel from "@/models/ExpenseSplit";
import InvitationModel from "@/models/Invitation";
import SettlementModel from "@/models/Settlement";
import TripModel from "@/models/Trip";
import TripMemberModel from "@/models/TripMember";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

type DeleteOutcome =
  | "not-found"
  | "forbidden"
  | "not-archived"
  | "financial-records"
  | "deleted";

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

function isObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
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

  let session: mongoose.ClientSession | undefined;
  try {
    await connectToDatabase();
    const transactionSession = await mongoose.startSession();
    session = transactionSession;
    let outcome: DeleteOutcome = "not-found";

    await transactionSession.withTransaction(async () => {
      outcome = "not-found";
      const membership = await TripMemberModel.findOne({
        trip: tripId,
        user: sessionUser.id,
        status: "active",
      })
        .select("role")
        .session(transactionSession)
        .exec();
      if (!membership) {
        return;
      }
      if (membership.role !== "admin") {
        outcome = "forbidden";
        return;
      }

      const trip = await TripModel.findById(tripId)
        .select("_id archivedAt")
        .session(transactionSession)
        .exec();
      if (!trip) {
        return;
      }
      if (!canPermanentlyDeleteTrip(trip.archivedAt)) {
        outcome = "not-archived";
        return;
      }

      const expense = await ExpenseModel.exists({ trip: tripId }).session(
        transactionSession,
      );
      const split = await ExpenseSplitModel.exists({ trip: tripId }).session(
        transactionSession,
      );
      const settlement = await SettlementModel.exists({
        trip: tripId,
      }).session(transactionSession);
      if (expense || split || settlement) {
        outcome = "financial-records";
        return;
      }

      await InvitationModel.deleteMany(
        { trip: tripId },
        { session: transactionSession },
      ).exec();
      await TripMemberModel.deleteMany(
        { trip: tripId },
        { session: transactionSession },
      ).exec();
      await TripModel.deleteOne(
        { _id: tripId },
        { session: transactionSession },
      ).exec();
      outcome = "deleted";
    });

    if (outcome === "not-found") {
      return jsonResponse({ error: "Trip not found." }, 404);
    }
    if (outcome === "forbidden") {
      return jsonResponse(
        { error: "Only trip admins can permanently delete a trip." },
        403,
      );
    }
    if (outcome === "not-archived") {
      return jsonResponse(
        { error: "Archive this trip before permanently deleting it." },
        409,
      );
    }
    if (outcome === "financial-records") {
      return jsonResponse(
        {
          error:
            "This trip has financial records and cannot be permanently deleted. Cancel or archive it instead.",
        },
        409,
      );
    }

    return jsonResponse({ deleted: true });
  } catch (error) {
    console.error("Trip could not be permanently deleted.", error);
    return jsonResponse(
      {
        error:
          "We could not safely delete this trip. Please try again or archive it.",
      },
      503,
    );
  } finally {
    await session?.endSession();
  }
}
