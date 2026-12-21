import { getAuthenticatedUser } from "@/lib/auth-session";
import { canModifyExpense } from "@/lib/expense-splits";
import {
  areExpenseMembersActive,
  parseExpenseInput,
} from "@/lib/expense-validation";
import { connectToDatabase } from "@/lib/mongodb";
import { getUtcStartOfToday } from "@/lib/trip-lifecycle";
import ExpenseModel from "@/models/Expense";
import ExpenseSplitModel from "@/models/ExpenseSplit";
import TripModel from "@/models/Trip";
import TripMemberModel from "@/models/TripMember";
import mongoose from "mongoose";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

function isObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
}

type ExpenseParams = {
  params: Promise<{ tripId: string; expenseId: string }>;
};

async function lockActiveTrip(
  tripId: string,
  session: mongoose.ClientSession,
) {
  return TripModel.findOneAndUpdate(
    {
      _id: tripId,
      status: { $nin: ["cancelled", "completed"] },
      endDate: { $gte: getUtcStartOfToday() },
      $or: [{ archivedAt: null }, { archivedAt: { $exists: false } }],
    },
    { $inc: { __v: 1 } },
    { new: true, session, timestamps: false },
  )
    .select("createdBy")
    .exec();
}

export async function PATCH(request: Request, { params }: ExpenseParams) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const { tripId, expenseId } = await params;
  if (
    !isObjectId(tripId) ||
    !isObjectId(expenseId) ||
    !isObjectId(sessionUser.id)
  ) {
    return jsonResponse({ error: "Expense not found." }, 404);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Submit valid expense details." }, 400);
  }
  const parsed = parseExpenseInput(body);
  if ("error" in parsed) {
    return jsonResponse({ error: parsed.error }, 400);
  }

  let session: mongoose.ClientSession | undefined;
  const resultState: {
    outcome:
      | "updated"
      | "not-found"
      | "forbidden"
      | "invalid-members"
      | "settled";
  } = { outcome: "not-found" };
  try {
    await connectToDatabase();
    session = await mongoose.startSession();
    const transactionSession = session;
    await transactionSession.withTransaction(async () => {
      resultState.outcome = "not-found";
      const membership = await TripMemberModel.findOne({
        trip: tripId,
        user: sessionUser.id,
        status: "active",
      })
        .select("role")
        .session(transactionSession)
        .exec();
      const trip = await TripModel.findById(tripId)
        .select("createdBy")
        .session(transactionSession)
        .exec();
      const expense = await ExpenseModel.findOne({
        _id: expenseId,
        trip: tripId,
      })
        .session(transactionSession)
        .exec();
      if (!trip || !membership || !expense) return;

      const isAdmin =
        membership.role === "admin" ||
        trip.createdBy.toString() === sessionUser.id;
      if (
        !canModifyExpense(
          sessionUser.id,
          expense.createdBy.toString(),
          isAdmin,
        )
      ) {
        resultState.outcome = "forbidden";
        return;
      }

      const activeTrip = await lockActiveTrip(tripId, transactionSession);
      if (!activeTrip) return;

      const settledShare = await ExpenseSplitModel.exists({
        expense: expenseId,
        isPaid: true,
      }).session(transactionSession);
      if (settledShare) {
        resultState.outcome = "settled";
        return;
      }

      const memberRecords = await TripMemberModel.find({
        trip: tripId,
        user: { $in: [parsed.input.paidBy, ...parsed.input.participantIds] },
        status: "active",
      })
        .select("user")
        .session(transactionSession)
        .lean()
        .exec();
      if (
        !areExpenseMembersActive(
          parsed.input.paidBy,
          parsed.input.participantIds,
          memberRecords.map((record) => record.user.toString()),
        )
      ) {
        resultState.outcome = "invalid-members";
        return;
      }

      expense.set({
        paidBy: parsed.input.paidBy,
        title: parsed.input.title,
        description: parsed.input.description,
        amount: parsed.input.amount,
        category: parsed.input.category,
        date: parsed.input.date,
        splitType: parsed.input.splitType,
      });
      await expense.save({ session: transactionSession });
      await ExpenseSplitModel.deleteMany(
        { expense: expenseId, trip: tripId },
        { session: transactionSession },
      ).exec();
      await ExpenseSplitModel.create(
        parsed.input.shares.map((share) => ({
          expense: expense._id,
          trip: tripId,
          user: share.userId,
          shareAmount: share.shareAmount,
          isPaid: false,
        })),
        { session: transactionSession, ordered: true  },
      );
      resultState.outcome = "updated";
    });

    if (resultState.outcome === "forbidden") {
      return jsonResponse(
        { error: "Only the expense creator or a trip admin can edit it." },
        403,
      );
    }
    if (resultState.outcome === "invalid-members") {
      return jsonResponse(
        { error: "The payer and participants must be active trip members." },
        400,
      );
    }
    if (resultState.outcome === "settled") {
      return jsonResponse(
        { error: "An expense with paid shares can no longer be edited." },
        409,
      );
    }
    if (resultState.outcome !== "updated") {
      return jsonResponse(
        { error: "Expense not found or trip no longer accepts changes." },
        404,
      );
    }
    return jsonResponse({ updated: true });
  } catch {
    console.error("Trip expense could not be updated.");
    return jsonResponse(
      { error: "We could not update this expense right now." },
      500,
    );
  } finally {
    await session?.endSession();
  }
}

export async function DELETE(_request: Request, { params }: ExpenseParams) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const { tripId, expenseId } = await params;
  if (
    !isObjectId(tripId) ||
    !isObjectId(expenseId) ||
    !isObjectId(sessionUser.id)
  ) {
    return jsonResponse({ error: "Expense not found." }, 404);
  }

  let session: mongoose.ClientSession | undefined;
  const resultState: {
    outcome: "deleted" | "not-found" | "forbidden" | "settled";
  } = { outcome: "not-found" };
  try {
    await connectToDatabase();
    session = await mongoose.startSession();
    const transactionSession = session;
    await transactionSession.withTransaction(async () => {
      resultState.outcome = "not-found";
      const membership = await TripMemberModel.findOne({
        trip: tripId,
        user: sessionUser.id,
        status: "active",
      })
        .select("role")
        .session(transactionSession)
        .exec();
      const trip = await TripModel.findById(tripId)
        .select("createdBy")
        .session(transactionSession)
        .exec();
      const expense = await ExpenseModel.findOne({
        _id: expenseId,
        trip: tripId,
      })
        .select("createdBy")
        .session(transactionSession)
        .exec();
      if (!trip || !membership || !expense) return;

      const isAdmin =
        membership.role === "admin" ||
        trip.createdBy.toString() === sessionUser.id;
      if (
        !canModifyExpense(
          sessionUser.id,
          expense.createdBy.toString(),
          isAdmin,
        )
      ) {
        resultState.outcome = "forbidden";
        return;
      }

      const activeTrip = await lockActiveTrip(tripId, transactionSession);
      if (!activeTrip) return;

      const settledShare = await ExpenseSplitModel.exists({
        expense: expenseId,
        isPaid: true,
      }).session(transactionSession);
      if (settledShare) {
        resultState.outcome = "settled";
        return;
      }

      await ExpenseSplitModel.deleteMany(
        { expense: expenseId, trip: tripId },
        { session: transactionSession },
      ).exec();
      const deleted = await ExpenseModel.deleteOne(
        { _id: expenseId, trip: tripId },
        { session: transactionSession },
      ).exec();
      if (deleted.deletedCount === 1) {
        resultState.outcome = "deleted";
      }
    });

    if (resultState.outcome === "forbidden") {
      return jsonResponse(
        { error: "Only the expense creator or a trip admin can delete it." },
        403,
      );
    }
    if (resultState.outcome === "settled") {
      return jsonResponse(
        { error: "An expense with paid shares can no longer be deleted." },
        409,
      );
    }
    if (resultState.outcome !== "deleted") {
      return jsonResponse(
        { error: "Expense not found or trip no longer accepts changes." },
        404,
      );
    }
    return jsonResponse({ deleted: true });
  } catch {
    console.error("Trip expense could not be deleted.");
    return jsonResponse(
      { error: "We could not delete this expense right now." },
      500,
    );
  } finally {
    await session?.endSession();
  }
}
