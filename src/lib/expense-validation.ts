import {
  areTripMembersSelected,
  calculateCustomShares,
  calculateEqualShares,
  parseAmountToPaise,
  type ExpenseShare,
} from "@/lib/expense-splits";

export type ExpenseCategory =
  | "food"
  | "transport"
  | "hotel"
  | "shopping"
  | "other";

export type ExpenseSplitMethod = "equal" | "custom";

export interface ParsedExpenseInput {
  title: string;
  description: string;
  amount: number;
  category: ExpenseCategory;
  date: Date;
  paidBy: string;
  participantIds: string[];
  splitType: ExpenseSplitMethod;
  shares: ExpenseShare[];
}

const CATEGORIES = new Set<ExpenseCategory>([
  "food",
  "transport",
  "hotel",
  "shopping",
  "other",
]);
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

export function parseExpenseInput(
  value: unknown,
):
  | { input: ParsedExpenseInput }
  | { error: string } {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    Object.keys(value).some(
      (key) =>
        ![
          "title",
          "description",
          "amount",
          "category",
          "date",
          "paidBy",
          "participantIds",
          "splitType",
          "customShares",
        ].includes(key),
    )
  ) {
    return { error: "Submit valid expense details." };
  }

  const body = value as Record<string, unknown>;
  const title =
    typeof body.title === "string" ? body.title.trim() : "";
  const description =
    body.description === undefined || body.description === null
      ? ""
      : typeof body.description === "string"
        ? body.description.trim()
        : null;
  const amount = parseAmountToPaise(body.amount);
  const category = body.category;
  const date =
    typeof body.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(body.date)
      ? new Date(`${body.date}T00:00:00.000Z`)
      : null;
  const paidBy =
    typeof body.paidBy === "string" && OBJECT_ID_PATTERN.test(body.paidBy)
      ? body.paidBy
      : null;
  const participantIds = body.participantIds;
  const splitType = body.splitType;

  if (
    !title ||
    title.length > 120 ||
    description === null ||
    description.length > 1000 ||
    amount === null ||
    typeof category !== "string" ||
    !CATEGORIES.has(category as ExpenseCategory) ||
    !date ||
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== body.date ||
    !paidBy ||
    !Array.isArray(participantIds) ||
    participantIds.length === 0 ||
    participantIds.some(
      (participantId) =>
        typeof participantId !== "string" ||
        !OBJECT_ID_PATTERN.test(participantId),
    ) ||
    (splitType !== "equal" && splitType !== "custom")
  ) {
    return {
      error:
        "Enter a title, positive amount, valid date, category, payer, and at least one valid participant.",
    };
  }

  if (new Set(participantIds).size !== participantIds.length) {
    return { error: "Expense participants must be unique." };
  }

  const shares =
    splitType === "equal"
      ? calculateEqualShares(amount, participantIds)
      : calculateCustomShares(amount, participantIds, body.customShares);
  if (!shares) {
    return {
      error:
        "Custom shares must be non-negative and add up exactly to the expense total.",
    };
  }

  return {
    input: {
      title,
      description,
      amount,
      category: category as ExpenseCategory,
      date,
      paidBy,
      participantIds,
      splitType,
      shares,
    },
  };
}

export function areExpenseMembersActive(
  payerId: string,
  participantIds: string[],
  activeMemberIds: string[],
): boolean {
  return areTripMembersSelected(payerId, participantIds, activeMemberIds);
}
