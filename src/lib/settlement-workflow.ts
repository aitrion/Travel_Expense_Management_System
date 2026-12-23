export type SettlementWorkflowStatus =
  | "pending"
  | "completed"
  | "cancelled"
  | "rejected";
export type SettlementAction = "confirm" | "reject" | "cancel";
export type PaymentVisibility =
  | "private"
  | "trip_members"
  | "receiving_only";

export type SettlementBalance = {
  userId: string;
  netPosition: number;
};

export type SettlementObligation = {
  fromUser: string;
  toUser: string;
  amount: number;
};

export type SettlementPlan = {
  balanced: boolean;
  obligations: SettlementObligation[];
};

export function isPositivePaiseAmount(amount: unknown): amount is number {
  return typeof amount === "number" && Number.isSafeInteger(amount) && amount > 0;
}

export function getSettlementTransitionResult(
  status: SettlementWorkflowStatus,
  fromUser: string,
  toUser: string,
  actorId: string,
  action: SettlementAction,
): "allowed" | "forbidden" | "invalid-status" {
  if (status !== "pending") return "invalid-status";
  const expectedActor = action === "cancel" ? fromUser : toUser;
  return expectedActor.toLowerCase() === actorId.toLowerCase()
    ? "allowed"
    : "forbidden";
}

export function getSettlementActionStatus(
  action: SettlementAction,
): SettlementWorkflowStatus {
  if (action === "confirm") return "completed";
  return action === "reject" ? "rejected" : "cancelled";
}

export function canViewPaymentInformation(
  visibility: PaymentVisibility,
  hasPendingSettlement: boolean,
): boolean {
  return (
    visibility === "trip_members" ||
    (visibility === "receiving_only" && hasPendingSettlement)
  );
}

export type PaymentContacts = {
  upiId: string | null;
  mobileNumber: string | null;
};

export type PaymentInfoPayload = PaymentContacts & {
  qrCodeDataUrl: string | null;
  paymentUri: string | null;
  amountPaise: number | null;
  currency: string | null;
};

export function normalizePaymentContacts(
  upiId: unknown,
  mobileNumber: unknown,
): PaymentContacts {
  return {
    upiId:
      typeof upiId === "string" && upiId.trim() ? upiId.trim() : null,
    mobileNumber:
      typeof mobileNumber === "string" && mobileNumber.trim()
        ? mobileNumber.trim()
        : null,
  };
}

export function hasPaymentContact(contacts: PaymentContacts): boolean {
  return Boolean(contacts.upiId || contacts.mobileNumber);
}

export function buildPaymentInfoPayload(
  contacts: PaymentContacts,
  qrCodeDataUrl: string | null,
  paymentUri: string | null,
  amountPaise: number | null,
  currency: string | null,
): PaymentInfoPayload {
  return {
    ...contacts,
    qrCodeDataUrl,
    paymentUri,
    amountPaise,
    currency,
  };
}

export function calculateSettlementPlan(
  balances: SettlementBalance[],
): SettlementPlan {
  const memberIds = new Set<string>();
  for (const member of balances) {
    if (
      !member.userId ||
      memberIds.has(member.userId) ||
      !Number.isSafeInteger(member.netPosition)
    ) {
      return { balanced: false, obligations: [] };
    }
    memberIds.add(member.userId);
  }

  if (balances.length === 0) {
    return { balanced: false, obligations: [] };
  }
  const debtors = balances
    .filter((member) => member.netPosition < 0)
    .map((member) => ({
      userId: member.userId,
      amount: -member.netPosition,
    }))
    .sort(
      (left, right) =>
        right.amount - left.amount || left.userId.localeCompare(right.userId),
    );
  const creditors = balances
    .filter((member) => member.netPosition > 0)
    .map((member) => ({
      userId: member.userId,
      amount: member.netPosition,
    }))
    .sort(
      (left, right) =>
        right.amount - left.amount || left.userId.localeCompare(right.userId),
    );
  const totalOwed = debtors.reduce((sum, member) => sum + member.amount, 0);
  const totalReceivable = creditors.reduce(
    (sum, member) => sum + member.amount,
    0,
  );
  if (
    !Number.isSafeInteger(totalOwed) ||
    !Number.isSafeInteger(totalReceivable) ||
    totalOwed !== totalReceivable
  ) {
    return { balanced: false, obligations: [] };
  }

  const obligations: SettlementObligation[] = [];
  for (const debtor of debtors) {
    const exactMatch = creditors.find(
      (creditor) =>
        creditor.amount > 0 && creditor.amount === debtor.amount,
    );
    if (!exactMatch || debtor.amount === 0) continue;
    obligations.push({
      fromUser: debtor.userId,
      toUser: exactMatch.userId,
      amount: debtor.amount,
    });
    exactMatch.amount = 0;
    debtor.amount = 0;
  }

  const remainingDebtors = debtors.filter((member) => member.amount > 0);
  const remainingCreditors = creditors.filter((member) => member.amount > 0);
  let debtorIndex = 0;
  let creditorIndex = 0;
  while (
    debtorIndex < remainingDebtors.length &&
    creditorIndex < remainingCreditors.length
  ) {
    const debtor = remainingDebtors[debtorIndex];
    const creditor = remainingCreditors[creditorIndex];
    const amount = Math.min(debtor.amount, creditor.amount);
    if (amount > 0) {
      obligations.push({
        fromUser: debtor.userId,
        toUser: creditor.userId,
        amount,
      });
    }
    debtor.amount -= amount;
    creditor.amount -= amount;
    if (debtor.amount === 0) debtorIndex += 1;
    if (creditor.amount === 0) creditorIndex += 1;
  }

  return { balanced: true, obligations };
}

export function canCreateFinalSettlement(
  plan: SettlementPlan,
  fromUser: string,
  toUser: string,
  amount: number,
): boolean {
  if (!plan.balanced || !isPositivePaiseAmount(amount)) return false;
  const obligation = plan.obligations.find(
    (item) =>
      item.fromUser === fromUser &&
      item.toUser === toUser,
  );
  return Boolean(obligation && amount <= obligation.amount);
}

export function canCreateTripSettlement(
  isFinalTrip: boolean,
  plan: SettlementPlan | null,
  fromUser: string,
  toUser: string,
  amount: number,
): boolean {
  if (!isPositivePaiseAmount(amount)) return false;
  return (
    !isFinalTrip ||
    Boolean(plan && canCreateFinalSettlement(plan, fromUser, toUser, amount))
  );
}

export function canRemoveTripMember(
  netPosition: number,
  hasPendingSettlement: boolean,
): boolean {
  return (
    Number.isSafeInteger(netPosition) &&
    netPosition === 0 &&
    !hasPendingSettlement
  );
}

export function canConfirmFinalSettlement(
  balances: SettlementBalance[],
  fromUser: string,
  toUser: string,
  amount: number,
): boolean {
  if (
    !isPositivePaiseAmount(amount) ||
    !calculateSettlementPlan(balances).balanced
  ) {
    return false;
  }
  const sender = balances.find((member) => member.userId === fromUser);
  const recipient = balances.find((member) => member.userId === toUser);
  return Boolean(
    sender &&
      recipient &&
      sender.netPosition < 0 &&
      recipient.netPosition > 0 &&
      amount <= Math.min(-sender.netPosition, recipient.netPosition),
  );
}
