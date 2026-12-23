import assert from "node:assert/strict";
import test from "node:test";
import {
  applySettlementAdjustments,
  calculateTripExpenseSummary,
} from "../src/lib/trip-expense-summary.ts";
import {
  canPermanentlyDeleteTrip,
  canCompleteTrip,
  canModifyTrip,
  canModifyTripSettlement,
  isTripCompleted,
} from "../src/lib/trip-lifecycle.ts";

const members = ["A", "B", "C", "D", "E", "F", "G", "H"];
const now = new Date("2026-12-21T12:00:00.000Z");
const currentEndDate = new Date("2026-12-25T00:00:00.000Z");
const pastEndDate = new Date("2026-12-20T00:00:00.000Z");

test("trip totals use actual expense and participant split records", () => {
  const expenses = [
    { amount: 60000, category: "food", paidBy: "H" },
    { amount: 400000, category: "transport", paidBy: "G" },
  ];
  const splits = [
    ...members.slice(0, 6).map((user) => ({ user, shareAmount: 10000 })),
    ...members.map((user) => ({ user, shareAmount: 50000 })),
  ];
  const summary = calculateTripExpenseSummary(expenses, splits, members);

  assert.equal(summary.totalExpenses, 460000);
  assert.equal(summary.totalPaid, 460000);
  assert.equal(summary.totalAllocatedShares, 460000);
  assert.deepEqual(summary.categoryTotals, {
    food: 60000,
    transport: 400000,
    hotel: 0,
    shopping: 0,
    other: 0,
  });
  assert.deepEqual(
    summary.members.map((member) => member.totalShare),
    [60000, 60000, 60000, 60000, 60000, 60000, 50000, 50000],
  );
  assert.equal(summary.members[7].totalPaid, 60000);
  assert.equal(summary.members[7].netPosition, 10000);
  assert.deepEqual(summary.paidByPayer, [
    { userId: "G", amount: 400000 },
    { userId: "H", amount: 60000 },
  ]);
});

test("completed and expired trips cannot be ended or modified", () => {
  assert.equal(canCompleteTrip("ongoing", null, currentEndDate, now), true);
  assert.equal(canCompleteTrip("completed", null, currentEndDate, now), false);
  assert.equal(canCompleteTrip("cancelled", null, currentEndDate, now), false);
  assert.equal(canCompleteTrip("ongoing", new Date(), currentEndDate, now), false);
  assert.equal(canCompleteTrip("ongoing", null, pastEndDate, now), false);
  assert.equal(isTripCompleted("upcoming", pastEndDate, now), true);
  assert.equal(canModifyTrip("completed", null, currentEndDate, now), false);
  assert.equal(canModifyTrip("ongoing", null, pastEndDate, now), false);
  assert.equal(canModifyTrip("ongoing", null, currentEndDate, now), true);
});

test("settlements remain eligible after completion or expiry, but not after cancellation or archiving", () => {
  const completedTrip = {
    status: "completed",
    archivedAt: null,
    endDate: pastEndDate,
  };
  const expiredTrip = {
    status: "ongoing",
    archivedAt: null,
    endDate: pastEndDate,
  };
  const cancelledTrip = {
    status: "cancelled",
    archivedAt: null,
    endDate: currentEndDate,
  };
  const archivedTrip = {
    status: "ongoing",
    archivedAt: new Date("2026-12-21T00:00:00.000Z"),
    endDate: currentEndDate,
  };

  assert.equal(
    canModifyTripSettlement(completedTrip.status, completedTrip.archivedAt),
    true,
  );
  assert.equal(
    canModifyTripSettlement(expiredTrip.status, expiredTrip.archivedAt),
    true,
  );
  assert.equal(
    canModifyTripSettlement(cancelledTrip.status, cancelledTrip.archivedAt),
    false,
  );
  assert.equal(
    canModifyTripSettlement(archivedTrip.status, archivedTrip.archivedAt),
    false,
  );
});

test("permanent deletion requires an archived trip", () => {
  assert.equal(canPermanentlyDeleteTrip(undefined), false);
  assert.equal(canPermanentlyDeleteTrip(null), false);
  assert.equal(
    canPermanentlyDeleteTrip(new Date("2026-12-21T00:00:00.000Z")),
    true,
  );
});

test("only completed settlements adjust member net positions", () => {
  const members = [
    { userId: "sender", netPosition: 12000 },
    { userId: "recipient", netPosition: -12000 },
  ];
  const adjusted = applySettlementAdjustments(members, [
    {
      fromUser: "sender",
      toUser: "recipient",
      amount: 3000,
      status: "completed",
    },
    {
      fromUser: "sender",
      toUser: "recipient",
      amount: 1500,
      status: "completed",
    },
    {
      fromUser: "sender",
      toUser: "recipient",
      amount: 2000,
      status: "pending",
    },
    {
      fromUser: "recipient",
      toUser: "sender",
      amount: 1000,
      status: "cancelled",
    },
    {
      fromUser: "recipient",
      toUser: "sender",
      amount: 800,
      status: "rejected",
    },
  ]);

  assert.deepEqual(
    adjusted.map((member) => member.adjustedNetPosition),
    [16500, -16500],
  );
  assert.deepEqual(
    adjusted.map((member) => member.netPosition),
    [12000, -12000],
  );
});
