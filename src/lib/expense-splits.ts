export interface ExpenseShare {
  userId: string;
  shareAmount: number;
}

export function canCreateExpense(membership: {
  status: string;
  canAddExpenses?: boolean;
} | null): boolean {
  return membership?.status === "active" && membership.canAddExpenses === true;
}

export function canModifyExpense(
  actorId: string,
  creatorId: string,
  isAdmin: boolean,
): boolean {
  return isAdmin || actorId === creatorId;
}

export function areTripMembersSelected(
  payerId: string,
  participantIds: string[],
  activeMemberIds: string[],
): boolean {
  const activeMembers = new Set(activeMemberIds);
  return (
    activeMembers.has(payerId) &&
    participantIds.length > 0 &&
    new Set(participantIds).size === participantIds.length &&
    participantIds.every((userId) => activeMembers.has(userId))
  );
}

export function parseAmountToPaise(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{1,12}(?:\.\d{1,2})?$/.test(value)) {
    return null;
  }

  const [whole, fraction = ""] = value.split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

export function calculateEqualShares(
  amountPaise: number,
  participantIds: string[],
): ExpenseShare[] {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new Error("Expense amount must be a positive number of paise.");
  }
  if (participantIds.length === 0) {
    throw new Error("Select at least one expense participant.");
  }
  if (new Set(participantIds).size !== participantIds.length) {
    throw new Error("Expense participants must be unique.");
  }

  const baseShare = Math.floor(amountPaise / participantIds.length);
  const remainder = amountPaise % participantIds.length;

  return participantIds.map((userId, index) => ({
    userId,
    shareAmount: baseShare + (index < remainder ? 1 : 0),
  }));
}

export function calculateCustomShares(
  amountPaise: number,
  participantIds: string[],
  customShares: unknown,
): ExpenseShare[] | null {
  if (
    !Number.isSafeInteger(amountPaise) ||
    amountPaise <= 0 ||
    participantIds.length === 0 ||
    new Set(participantIds).size !== participantIds.length ||
    typeof customShares !== "object" ||
    customShares === null ||
    Array.isArray(customShares)
  ) {
    return null;
  }

  const values = customShares as Record<string, unknown>;
  const keys = Object.keys(values);
  if (
    keys.length !== participantIds.length ||
    keys.some((userId) => !participantIds.includes(userId))
  ) {
    return null;
  }

  const shares: ExpenseShare[] = [];
  let total = 0;
  for (const userId of participantIds) {
    const shareAmount = parseShareAmountToPaise(values[userId]);
    if (shareAmount === null) {
      return null;
    }
    total += shareAmount;
    if (!Number.isSafeInteger(total)) {
      return null;
    }
    shares.push({ userId, shareAmount });
  }

  return total === amountPaise ? shares : null;
}

export function parseShareAmountToPaise(value: unknown): number | null {
  if (
    typeof value !== "string" ||
    !/^\d{1,12}(?:\.\d{1,2})?$/.test(value)
  ) {
    return null;
  }

  const [whole, fraction = ""] = value.split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(amount) ? amount : null;
}
