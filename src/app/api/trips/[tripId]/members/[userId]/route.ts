import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import { getUtcStartOfToday } from "@/lib/trip-lifecycle";
import { applySettlementAdjustments } from "@/lib/trip-expense-summary";
import { canRemoveTripMember } from "@/lib/settlement-workflow";
import ExpenseModel from "@/models/Expense";
import ExpenseSplitModel from "@/models/ExpenseSplit";
import SettlementModel from "@/models/Settlement";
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

type RemoveOutcome =
  | "not-found"
  | "forbidden"
  | "creator"
  | "last-admin"
  | "financial-obligations"
  | "removed";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ tripId: string; userId: string }> },
) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const { tripId, userId } = await params;
  if (
    !isObjectId(tripId) ||
    !isObjectId(userId) ||
    !isObjectId(sessionUser.id)
  ) {
    return jsonResponse({ error: "Trip member not found." }, 404);
  }
  if (userId === sessionUser.id) {
    return jsonResponse(
      { error: "You cannot remove your own trip membership." },
      409,
    );
  }

  let dbSession: mongoose.ClientSession | undefined;

  try {
    await connectToDatabase();
    dbSession = await mongoose.startSession();
    const activeSession = dbSession;

    const outcome = await activeSession.withTransaction(async (): Promise<RemoveOutcome> => {
      const trip = await TripModel.findById(tripId)
        .select("createdBy")
        .session(activeSession)
        .exec();
      const adminMembership = await TripMemberModel.findOne({
        trip: tripId,
        user: sessionUser.id,
        status: "active",
      })
        .select("role")
        .session(activeSession)
        .exec();
      if (!trip || !adminMembership) {
        return "not-found";
      }
      if (
        adminMembership.role !== "admin" &&
        trip.createdBy.toString() !== sessionUser.id
      ) {
        return "forbidden";
      }

      const currentTrip = await TripModel.findOneAndUpdate(
        {
          _id: tripId,
          status: { $ne: "completed" },
          endDate: { $gte: getUtcStartOfToday() },
        },
        { $inc: { __v: 1 } },
        { new: true, session: activeSession, timestamps: false },
      )
        .select("createdBy")
        .exec();
      if (!currentTrip) {
        return "not-found";
      }

      const targetMembership = await TripMemberModel.findOne({
        trip: tripId,
        user: userId,
        status: "active",
      })
        .select("role user")
        .session(activeSession)
        .exec();
      if (!targetMembership) {
        return "not-found";
      }
      if (currentTrip.createdBy.toString() === userId) {
        return "creator";
      }
      if (targetMembership.role === "admin") {
        const activeAdminCount = await TripMemberModel.countDocuments({
          trip: tripId,
          role: "admin",
          status: "active",
        }).session(activeSession);
        if (activeAdminCount <= 1) {
          return "last-admin";
        }
      }

      const expenses = await ExpenseModel.find({
        trip: tripId,
        paidBy: userId,
      })
        .select("amount")
        .session(activeSession)
        .lean()
        .exec();
      const splits = await ExpenseSplitModel.find({
        trip: tripId,
        user: userId,
      })
        .select("shareAmount")
        .session(activeSession)
        .lean()
        .exec();
      const settlements = await SettlementModel.find({
        trip: tripId,
        $or: [{ fromUser: userId }, { toUser: userId }],
      })
        .select("fromUser toUser amount status")
        .session(activeSession)
        .lean()
        .exec();
      const netPosition =
        expenses.reduce((total, expense) => total + expense.amount, 0) -
        splits.reduce((total, split) => total + split.shareAmount, 0);
      const [memberBalance] = applySettlementAdjustments(
        [{ userId: targetMembership.user.toString(), netPosition }],
        settlements.map((settlement) => ({
          fromUser: settlement.fromUser.toString(),
          toUser: settlement.toUser.toString(),
          amount: settlement.amount,
          status: settlement.status,
        })),
      );
      const hasPendingSettlement = settlements.some(
        (settlement) => settlement.status === "pending",
      );
      if (
        !memberBalance ||
        !canRemoveTripMember(
          memberBalance.adjustedNetPosition,
          hasPendingSettlement,
        )
      ) {
        return "financial-obligations";
      }

      const removed = await TripMemberModel.findOneAndUpdate(
        {
          _id: targetMembership._id,
          trip: tripId,
          user: userId,
          status: "active",
        },
        { $set: { status: "removed" } },
        { new: true, session: activeSession },
      )
        .select("_id")
        .exec();
      return removed ? "removed" : "not-found";
    });

    if (outcome === "forbidden") {
      return jsonResponse(
        { error: "Only trip admins can remove members." },
        403,
      );
    }
    if (outcome === "creator") {
      return jsonResponse(
        { error: "The trip creator cannot be removed." },
        409,
      );
    }
    if (outcome === "last-admin") {
      return jsonResponse(
        { error: "The last active trip admin cannot be removed." },
        409,
      );
    }
    if (outcome === "financial-obligations") {
      return jsonResponse(
        {
          error:
            "Settle this member's outstanding balance and resolve pending payments before removing them.",
        },
        409,
      );
    }
    if (outcome !== "removed") {
      return jsonResponse({ error: "Trip member not found." }, 404);
    }

    return jsonResponse({ removed: true });
  } catch (error) {
    console.error("Trip member could not be removed.", error);
    return jsonResponse(
      { error: "We could not remove this trip member right now." },
      500,
    );
  } finally {
    await dbSession?.endSession();
  }
}
