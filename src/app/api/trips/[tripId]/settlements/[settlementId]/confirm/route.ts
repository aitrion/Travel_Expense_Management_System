import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import {
  getFinalSettlementSnapshot,
  lockActiveTripForSettlement,
} from "@/lib/trip-settlements";
import SettlementModel from "@/models/Settlement";
import TripMemberModel from "@/models/TripMember";
import {
  canConfirmFinalSettlement,
  getSettlementActionStatus,
  getSettlementTransitionResult,
} from "@/lib/settlement-workflow";
import { isTripCompleted } from "@/lib/trip-lifecycle";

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

  let session: mongoose.ClientSession | undefined;
  const resultState: {
    outcome:
      | "confirmed"
      | "not-found"
      | "forbidden"
      | "trip-closed"
      | "invalid-status"
      | "invalid-obligation";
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
        .select("fromUser toUser amount status")
        .session(transactionSession)
        .exec();
      if (!settlement) return;
      const transition = getSettlementTransitionResult(
        settlement.status,
        settlement.fromUser.toString(),
        settlement.toUser.toString(),
        sessionUser.id,
        "confirm",
      );
      if (transition === "forbidden") {
        resultState.outcome = "forbidden";
        return;
      }
      if (transition === "invalid-status") {
        resultState.outcome = "invalid-status";
        return;
      }

      if (isTripCompleted(activeTrip.status, activeTrip.endDate)) {
        const snapshot = await getFinalSettlementSnapshot(
          tripId,
          transactionSession,
        );
        if (
          !canConfirmFinalSettlement(
            snapshot.balances,
            settlement.fromUser.toString(),
            settlement.toUser.toString(),
            settlement.amount,
          )
        ) {
          resultState.outcome = "invalid-obligation";
          return;
        }
      }

      const updated = await SettlementModel.findOneAndUpdate(
        {
          _id: settlementId,
          trip: tripId,
          toUser: sessionUser.id,
          status: "pending",
        },
        {
          $set: {
            status: getSettlementActionStatus("confirm"),
            settledAt: new Date(),
          },
        },
        { new: true, runValidators: true, session: transactionSession },
      )
        .select("_id")
        .exec();
      resultState.outcome = updated ? "confirmed" : "invalid-status";
    });

    if (resultState.outcome === "forbidden") {
      return jsonResponse(
        { error: "Only the recipient can confirm this payment." },
        403,
      );
    }
    if (resultState.outcome === "trip-closed") {
      return jsonResponse(
        { error: "This trip no longer accepts settlement changes." },
        409,
      );
    }
    if (resultState.outcome === "invalid-obligation") {
      return jsonResponse(
        {
          error:
            "This payment exceeds the remaining final-trip balance and cannot be confirmed.",
        },
        409,
      );
    }
    if (resultState.outcome === "invalid-status") {
      return jsonResponse(
        { error: "This payment is no longer pending and cannot be confirmed." },
        409,
      );
    }
    if (resultState.outcome !== "confirmed") {
      return jsonResponse({ error: "Settlement not found." }, 404);
    }
    return jsonResponse({ status: "completed" });
  } catch (error) {
    console.error("Trip settlement confirmation failed.", error);
    return jsonResponse(
      { error: "We could not confirm this payment right now." },
      500,
    );
  } finally {
    await session?.endSession();
  }
}
