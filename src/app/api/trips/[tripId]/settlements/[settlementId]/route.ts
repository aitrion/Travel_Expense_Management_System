import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import { lockActiveTripForSettlement } from "@/lib/trip-settlements";
import SettlementModel from "@/models/Settlement";
import TripMemberModel from "@/models/TripMember";
import {
  getSettlementActionStatus,
  getSettlementTransitionResult,
} from "@/lib/settlement-workflow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

function isObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ tripId: string; settlementId: string }> },
) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const { tripId, settlementId } = await params;
  if (
    !isObjectId(tripId) ||
    !isObjectId(settlementId) ||
    !isObjectId(sessionUser.id)
  ) {
    return jsonResponse({ error: "Settlement not found." }, 404);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Submit a valid settlement status." }, 400);
  }
  if (
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body) ||
    Object.keys(body).length !== 1 ||
    !("status" in body) ||
    body.status !== "cancelled"
  ) {
    return jsonResponse(
      { error: "Only a pending payment can be cancelled by its sender." },
      400,
    );
  }

  let session: mongoose.ClientSession | undefined;
  const resultState: {
    outcome:
      | "cancelled"
      | "not-found"
      | "forbidden"
      | "trip-closed"
      | "invalid-status";
  } = { outcome: "not-found" };
  try {
    await connectToDatabase();
    const transactionSession = await mongoose.startSession();
    session = transactionSession;
    await transactionSession.withTransaction(async () => {
      resultState.outcome = "not-found";
      const membership = await TripMemberModel.exists({
        trip: tripId,
        user: sessionUser.id,
        status: "active",
      }).session(transactionSession);
      if (!membership) return;

      const activeTrip = await lockActiveTripForSettlement(
        tripId,
        transactionSession,
      );
      if (!activeTrip) {
        resultState.outcome = "trip-closed";
        return;
      }

      const settlement = await SettlementModel.findOne({
        _id: settlementId,
        trip: tripId,
      })
        .select("fromUser toUser status")
        .session(transactionSession)
        .exec();
      if (!settlement) return;
      const transition = getSettlementTransitionResult(
        settlement.status,
        settlement.fromUser.toString(),
        settlement.toUser.toString(),
        sessionUser.id,
        "cancel",
      );
      if (transition === "forbidden") {
        resultState.outcome = "forbidden";
        return;
      }
      if (transition === "invalid-status") {
        resultState.outcome = "invalid-status";
        return;
      }

      const updated = await SettlementModel.findOneAndUpdate(
        {
          _id: settlementId,
          trip: tripId,
          fromUser: sessionUser.id,
          status: "pending",
        },
        { $set: { status: getSettlementActionStatus("cancel") } },
        { new: true, runValidators: true, session: transactionSession },
      )
        .select("_id")
        .exec();
      resultState.outcome = updated ? "cancelled" : "invalid-status";
    });

    if (resultState.outcome === "forbidden") {
      return jsonResponse(
        { error: "Only the sender can cancel this payment." },
        403,
      );
    }
    if (resultState.outcome === "trip-closed") {
      return jsonResponse(
        { error: "This trip no longer accepts settlement changes." },
        409,
      );
    }
    if (resultState.outcome === "invalid-status") {
      return jsonResponse(
        { error: "This payment is no longer pending and cannot be cancelled." },
        409,
      );
    }
    if (resultState.outcome !== "cancelled") {
      return jsonResponse({ error: "Settlement not found." }, 404);
    }
    return jsonResponse({ status: "cancelled" });
  } catch (error) {
    console.error("Trip settlement cancellation failed.", error);
    return jsonResponse(
      { error: "We could not cancel this payment right now." },
      500,
    );
  } finally {
    await session?.endSession();
  }
}
