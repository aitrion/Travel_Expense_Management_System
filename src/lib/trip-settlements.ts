import "server-only";

import type mongoose from "mongoose";
import ExpenseModel from "@/models/Expense";
import ExpenseSplitModel from "@/models/ExpenseSplit";
import SettlementModel from "@/models/Settlement";
import TripMemberModel from "@/models/TripMember";
import { canModifyTripSettlement } from "@/lib/trip-lifecycle";
import {
  applySettlementAdjustments,
  calculateTripExpenseSummary,
} from "@/lib/trip-expense-summary";
import { calculateSettlementPlan } from "@/lib/settlement-workflow";
import TripModel from "@/models/Trip";

export async function lockActiveTripForSettlement(
  tripId: string,
  session: mongoose.ClientSession,
) {
  const trip = await TripModel.findOneAndUpdate(
    {
      _id: tripId,
      status: { $ne: "cancelled" },
      $or: [{ archivedAt: null }, { archivedAt: { $exists: false } }],
    },
    { $inc: { __v: 1 } },
    { new: true, session, timestamps: false },
  )
    .select("_id status archivedAt endDate")
    .exec();
  return trip && canModifyTripSettlement(trip.status, trip.archivedAt)
    ? trip
    : null;
}

export async function getFinalSettlementSnapshot(
  tripId: string,
  session: mongoose.ClientSession,
) {
  const [expenses, splits, memberships, settlements] = await Promise.all([
    ExpenseModel.find({ trip: tripId })
      .select("amount paidBy category")
      .session(session)
      .lean()
      .exec(),
    ExpenseSplitModel.find({ trip: tripId })
      .select("user shareAmount")
      .session(session)
      .lean()
      .exec(),
    TripMemberModel.find({ trip: tripId, status: "active" })
      .select("user")
      .session(session)
      .lean()
      .exec(),
    SettlementModel.find({ trip: tripId })
      .select("fromUser toUser amount status")
      .session(session)
      .lean()
      .exec(),
  ]);
  const activeUserIds = new Set(
    memberships.map((member) => member.user.toString()),
  );
  const allUserIds = new Set(activeUserIds);
  for (const expense of expenses) allUserIds.add(expense.paidBy.toString());
  for (const split of splits) allUserIds.add(split.user.toString());
  for (const settlement of settlements) {
    allUserIds.add(settlement.fromUser.toString());
    allUserIds.add(settlement.toUser.toString());
  }

  const summary = calculateTripExpenseSummary(
    expenses.map((expense) => ({
      amount: expense.amount,
      category: expense.category,
      paidBy: expense.paidBy.toString(),
    })),
    splits.map((split) => ({
      user: split.user.toString(),
      shareAmount: split.shareAmount,
    })),
    [...allUserIds],
  );
  const adjustedMembers = applySettlementAdjustments(
    summary.members,
    settlements.map((settlement) => ({
      fromUser: settlement.fromUser.toString(),
      toUser: settlement.toUser.toString(),
      amount: settlement.amount,
      status: settlement.status,
    })),
  );
  const balances = adjustedMembers
    .filter((member) => activeUserIds.has(member.userId))
    .map((member) => ({
      userId: member.userId,
      netPosition: member.adjustedNetPosition,
    }));

  return { balances, plan: calculateSettlementPlan(balances) };
}
