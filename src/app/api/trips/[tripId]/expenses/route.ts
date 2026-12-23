import { getAuthenticatedUser } from "@/lib/auth-session";
import { canCreateExpense } from "@/lib/expense-splits";
import {
  areExpenseMembersActive,
  parseExpenseInput,
  type ExpenseCategory,
} from "@/lib/expense-validation";
import { connectToDatabase } from "@/lib/mongodb";
import {
  applySettlementAdjustments,
  calculateTripExpenseSummary,
} from "@/lib/trip-expense-summary";
import { getUtcStartOfToday } from "@/lib/trip-lifecycle";
import ExpenseModel from "@/models/Expense";
import ExpenseSplitModel from "@/models/ExpenseSplit";
import SettlementModel from "@/models/Settlement";
import TripModel from "@/models/Trip";
import TripMemberModel from "@/models/TripMember";
import UserModel from "@/models/User";
import mongoose from "mongoose";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };
const CATEGORIES: ExpenseCategory[] = [
  "food",
  "transport",
  "hotel",
  "shopping",
  "other",
];

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

function isObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
}

function parseDateFilter(value: string | null): Date | null | undefined {
  if (value === null) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? null
    : date;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function GET(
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

  const url = new URL(request.url);
  const category = url.searchParams.get("category");
  const payer = url.searchParams.get("payer");
  const from = parseDateFilter(url.searchParams.get("from"));
  const to = parseDateFilter(url.searchParams.get("to"));
  const search = url.searchParams.get("search")?.trim() ?? "";
  if (
    (category && !CATEGORIES.includes(category as ExpenseCategory)) ||
    (payer && !isObjectId(payer)) ||
    from === null ||
    to === null ||
    (from && to && from > to) ||
    search.length > 100
  ) {
    return jsonResponse({ error: "One or more expense filters are invalid." }, 400);
  }

  try {
    await connectToDatabase();
    const membership = await TripMemberModel.findOne({
      trip: tripId,
      user: sessionUser.id,
      status: "active",
    })
      .select("_id")
      .lean()
      .exec();
    if (!membership) {
      return jsonResponse({ error: "Trip not found." }, 404);
    }

    const expenseFilter: Record<string, unknown> = { trip: tripId };
    if (category) expenseFilter.category = category;
    if (payer) expenseFilter.paidBy = payer;
    if (from || to) {
      expenseFilter.date = {
        ...(from ? { $gte: from } : {}),
        ...(to
          ? {
              $lt: new Date(to.getTime() + 24 * 60 * 60 * 1000),
            }
          : {}),
      };
    }
    if (search) {
      const matcher = new RegExp(escapeRegex(search), "i");
      expenseFilter.$or = [{ title: matcher }, { description: matcher }];
    }

    const [expenses, allExpenses, splits, memberships, settlements] =
      await Promise.all([
        ExpenseModel.find(expenseFilter)
          .sort({ date: -1, createdAt: -1, _id: -1 })
          .lean()
          .exec(),
        ExpenseModel.find({ trip: tripId }).lean().exec(),
        ExpenseSplitModel.find({ trip: tripId }).lean().exec(),
        TripMemberModel.find({ trip: tripId })
          .select("user status")
          .sort({ joinedAt: 1, _id: 1 })
          .lean()
          .exec(),
        SettlementModel.find({ trip: tripId })
          .select("fromUser toUser amount status")
          .lean()
          .exec(),
      ]);

    const relevantUserIds = new Set<string>();
    for (const membershipRecord of memberships) {
      relevantUserIds.add(membershipRecord.user.toString());
    }
    for (const expense of allExpenses) {
      relevantUserIds.add(expense.paidBy.toString());
    }
    for (const split of splits) {
      relevantUserIds.add(split.user.toString());
    }
    for (const settlement of settlements) {
      relevantUserIds.add(settlement.fromUser.toString());
      relevantUserIds.add(settlement.toUser.toString());
    }
    const users = await UserModel.find({
      _id: { $in: [...relevantUserIds] },
    })
      .select("name email avatar")
      .lean()
      .exec();
    const usersById = new Map(
      users.map((user) => [user._id.toString(), user]),
    );
    const expenseById = new Map(
      allExpenses.map((expense) => [expense._id.toString(), expense]),
    );
    const tripSummary = calculateTripExpenseSummary(
      allExpenses.map((expense) => ({
        amount: expense.amount,
        category: expense.category,
        paidBy: expense.paidBy.toString(),
      })),
      splits.map((split) => ({
        user: split.user.toString(),
        shareAmount: split.shareAmount,
      })),
      [...relevantUserIds],
    );
    const membershipByUserId = new Map(
      memberships.map((membership) => [
        membership.user.toString(),
        membership.status,
      ]),
    );
    const splitsByExpense = new Map<string, typeof splits>();
    for (const split of splits) {
      const expenseId = split.expense.toString();
      const expenseSplits = splitsByExpense.get(expenseId) ?? [];
      expenseSplits.push(split);
      splitsByExpense.set(expenseId, expenseSplits);
    }

    const serializeExpense = (expense: (typeof expenses)[number]) => {
      const payerId = expense.paidBy.toString();
      const payerUser = usersById.get(payerId);
      const expenseSplits = splitsByExpense.get(expense._id.toString()) ?? [];
      return {
        id: expense._id.toString(),
        title: expense.title || expense.description || "Untitled expense",
        description: expense.description ?? "",
        amount: expense.amount,
        category: expense.category,
        date: expense.date.toISOString(),
        splitType: expense.splitType === "custom" ? "custom" : "equal",
        paidBy: {
          userId: payerId,
          name: payerUser?.name ?? "Former member",
          email: payerUser?.email ?? "",
        },
        createdBy: expense.createdBy.toString(),
        createdAt: expense.createdAt.toISOString(),
        updatedAt: expense.updatedAt.toISOString(),
        shares: expenseSplits.map((split) => {
          const userId = split.user.toString();
          const user = usersById.get(userId);
          return {
            userId,
            name: user?.name ?? "Former member",
            email: user?.email ?? "",
            shareAmount: split.shareAmount,
          };
        }),
      };
    };

    const adjustedMembers = applySettlementAdjustments(
      tripSummary.members,
      settlements.map((settlement) => ({
        fromUser: settlement.fromUser.toString(),
        toUser: settlement.toUser.toString(),
        amount: settlement.amount,
        status: settlement.status,
      })),
    );
    const members = adjustedMembers.map((memberTotals) => {
      const userId = memberTotals.userId;
      const user = usersById.get(userId);
      const memberSplits = splits.filter(
        (split) => split.user.toString() === userId,
      );
      const categoryShares: Record<ExpenseCategory, number> = {
        food: 0,
        transport: 0,
        hotel: 0,
        shopping: 0,
        other: 0,
      };
      for (const split of memberSplits) {
        const expense = expenseById.get(split.expense.toString());
        const expenseCategory = expense
          ? CATEGORIES.find(
              (candidate) => candidate === expense.category,
            )
          : undefined;
        if (expenseCategory) {
          categoryShares[expenseCategory] += split.shareAmount;
        }
      }

      return {
        userId,
        name: user?.name ?? "Trip member",
        email: user?.email ?? "",
        avatar: user?.avatar ?? null,
        isActiveMember: membershipByUserId.get(userId) === "active",
        membershipStatus: membershipByUserId.get(userId) ?? "historical",
        totalPaid: memberTotals.totalPaid,
        totalShare: memberTotals.totalShare,
        netPosition: memberTotals.netPosition,
        adjustedNetPosition: memberTotals.adjustedNetPosition,
        participatedExpenseCount: memberSplits.length,
        categoryShares,
        history: [...memberSplits]
          .sort((left, right) => {
            const leftDate = expenseById.get(left.expense.toString())?.date;
            const rightDate = expenseById.get(right.expense.toString())?.date;
            return (rightDate?.getTime() ?? 0) - (leftDate?.getTime() ?? 0);
          })
          .flatMap((split) => {
            const expense = expenseById.get(split.expense.toString());
            return expense
              ? [
                  {
                    expenseId: expense._id.toString(),
                    title:
                      expense.title ||
                      expense.description ||
                      "Untitled expense",
                    category: expense.category,
                    date: expense.date.toISOString(),
                    shareAmount: split.shareAmount,
                  },
                ]
              : [];
          }),
      };
    });

    return jsonResponse({
      expenses: expenses.map(serializeExpense),
      members,
      payers: tripSummary.paidByPayer.map((payerSummary) => ({
        userId: payerSummary.userId,
        amount: payerSummary.amount,
        name: usersById.get(payerSummary.userId)?.name ?? "Former member",
      })),
      summary: {
        totalExpenses: tripSummary.totalExpenses,
        totalPaid: tripSummary.totalPaid,
        totalAllocatedShares: tripSummary.totalAllocatedShares,
        categoryTotals: tripSummary.categoryTotals,
      },
    });
  } catch {
    console.error("Trip expenses could not be loaded.");
    return jsonResponse(
      { error: "We could not load trip expenses right now." },
      500,
    );
  }
}

export async function POST(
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
    return jsonResponse({ error: "Submit valid expense details." }, 400);
  }
  const parsed = parseExpenseInput(body);
  if ("error" in parsed) {
    return jsonResponse({ error: parsed.error }, 400);
  }

  let session: mongoose.ClientSession | undefined;
  const resultState: {
    outcome: "created" | "not-found" | "forbidden" | "invalid-members";
    expenseId?: string;
  } = { outcome: "not-found" };
  try {
    await connectToDatabase();
    session = await mongoose.startSession();
    const transactionSession = session;
    await transactionSession.withTransaction(async () => {
      resultState.outcome = "not-found";
      resultState.expenseId = undefined;

      const membership = await TripMemberModel.findOne({
        trip: tripId,
        user: sessionUser.id,
        status: "active",
      })
        .select("status canAddExpenses")
        .session(transactionSession)
        .exec();
      if (!membership) return;
      if (!canCreateExpense(membership)) {
        resultState.outcome = "forbidden";
        return;
      }

      const trip = await TripModel.findOneAndUpdate(
        {
          _id: tripId,
          status: { $nin: ["cancelled", "completed"] },
          endDate: { $gte: getUtcStartOfToday() },
          $or: [{ archivedAt: null }, { archivedAt: { $exists: false } }],
        },
        { $inc: { __v: 1 } },
        { new: true, session: transactionSession, timestamps: false },
      )
        .select("_id")
        .exec();
      if (!trip) return;

      const memberRecords = await TripMemberModel.find({
        trip: tripId,
        user: {
          $in: [
            parsed.input.paidBy,
            ...parsed.input.participantIds,
          ],
        },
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

      const [expense] = await ExpenseModel.create(
        [
          {
            trip: tripId,
            paidBy: parsed.input.paidBy,
            createdBy: sessionUser.id,
            title: parsed.input.title,
            description: parsed.input.description,
            amount: parsed.input.amount,
            category: parsed.input.category,
            date: parsed.input.date,
            splitType: parsed.input.splitType,
          },
        ],
        { session: transactionSession },
      );
      await ExpenseSplitModel.create(
        parsed.input.shares.map((share) => ({
          expense: expense._id,
          trip: tripId,
          user: share.userId,
          shareAmount: share.shareAmount,
          isPaid: false,
        })),
        { session: transactionSession, ordered: true },
      );
      resultState.expenseId = expense._id.toString();
      resultState.outcome = "created";
    });

    if (resultState.outcome === "forbidden") {
      return jsonResponse(
        { error: "You do not have permission to add trip expenses." },
        403,
      );
    }
    if (resultState.outcome === "invalid-members") {
      return jsonResponse(
        { error: "The payer and participants must be active trip members." },
        400,
      );
    }
    if (resultState.outcome !== "created" || !resultState.expenseId) {
      return jsonResponse(
        { error: "Trip not found or no longer accepts expenses." },
        404,
      );
    }
    return jsonResponse({ expenseId: resultState.expenseId }, 201);
  } catch (error) {
    console.error("Trip expense creation failed:", error);
    return jsonResponse(
      { error: "We could not create this expense right now." },
      500,
    );
  } finally {
    await session?.endSession();
  }
}
