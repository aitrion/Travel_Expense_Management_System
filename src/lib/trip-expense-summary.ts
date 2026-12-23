export type TripExpenseCategory =
  | "food"
  | "transport"
  | "hotel"
  | "shopping"
  | "other";

export interface SummaryExpense {
  amount: number;
  category: TripExpenseCategory;
  paidBy: string;
}

export interface SummarySplit {
  user: string;
  shareAmount: number;
}

export interface MemberExpenseTotals {
  userId: string;
  totalPaid: number;
  totalShare: number;
  netPosition: number;
}

export interface SettlementAdjustment {
  fromUser: string;
  toUser: string;
  amount: number;
  status: "pending" | "completed" | "cancelled" | "rejected";
}

export interface TripExpenseSummary {
  totalExpenses: number;
  totalPaid: number;
  totalAllocatedShares: number;
  categoryTotals: Record<TripExpenseCategory, number>;
  paidByPayer: { userId: string; amount: number }[];
  members: MemberExpenseTotals[];
}

export function applySettlementAdjustments<
  T extends { userId: string; netPosition: number },
>(
  members: T[],
  settlements: SettlementAdjustment[],
): (T & { adjustedNetPosition: number })[] {
  const adjustments = new Map(members.map((member) => [member.userId, 0]));
  for (const settlement of settlements) {
    if (settlement.status !== "completed") continue;
    adjustments.set(
      settlement.fromUser,
      (adjustments.get(settlement.fromUser) ?? 0) + settlement.amount,
    );
    adjustments.set(
      settlement.toUser,
      (adjustments.get(settlement.toUser) ?? 0) - settlement.amount,
    );
  }

  return members.map((member) => ({
    ...member,
    adjustedNetPosition:
      member.netPosition + (adjustments.get(member.userId) ?? 0),
  }));
}

export function calculateTripExpenseSummary(
  expenses: SummaryExpense[],
  splits: SummarySplit[],
  memberIds: string[],
): TripExpenseSummary {
  const memberTotals = new Map<string, { totalPaid: number; totalShare: number }>(
    memberIds.map((userId) => [userId, { totalPaid: 0, totalShare: 0 }]),
  );
  const paidByPayer = new Map<string, number>();
  const categoryTotals: Record<TripExpenseCategory, number> = {
    food: 0,
    transport: 0,
    hotel: 0,
    shopping: 0,
    other: 0,
  };
  let totalExpenses = 0;
  let totalAllocatedShares = 0;

  for (const expense of expenses) {
    totalExpenses += expense.amount;
    categoryTotals[expense.category] += expense.amount;
    paidByPayer.set(
      expense.paidBy,
      (paidByPayer.get(expense.paidBy) ?? 0) + expense.amount,
    );
    const payerTotals = memberTotals.get(expense.paidBy) ?? {
      totalPaid: 0,
      totalShare: 0,
    };
    payerTotals.totalPaid += expense.amount;
    memberTotals.set(expense.paidBy, payerTotals);
  }

  for (const split of splits) {
    totalAllocatedShares += split.shareAmount;
    const memberTotalsForSplit = memberTotals.get(split.user) ?? {
      totalPaid: 0,
      totalShare: 0,
    };
    memberTotalsForSplit.totalShare += split.shareAmount;
    memberTotals.set(split.user, memberTotalsForSplit);
  }

  const members = [...memberTotals.entries()]
    .map(([userId, totals]) => ({
      userId,
      totalPaid: totals.totalPaid,
      totalShare: totals.totalShare,
      netPosition: totals.totalPaid - totals.totalShare,
    }))
    .sort((left, right) => left.userId.localeCompare(right.userId));

  return {
    totalExpenses,
    totalPaid: [...paidByPayer.values()].reduce((total, amount) => total + amount, 0),
    totalAllocatedShares,
    categoryTotals,
    paidByPayer: [...paidByPayer.entries()]
      .map(([userId, amount]) => ({ userId, amount }))
      .sort((left, right) => right.amount - left.amount),
    members,
  };
}
