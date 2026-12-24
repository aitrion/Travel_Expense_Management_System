import assert from "node:assert/strict";
import test from "node:test";
import QRCode from "qrcode";
import { applySettlementAdjustments } from "../src/lib/trip-expense-summary.ts";
import {
  buildPaymentInfoPayload,
  calculateSettlementPlan,
  canConfirmFinalSettlement,
  canCreateTripSettlement,
  canRemoveTripMember,
  canViewPaymentInformation,
  getSettlementActionStatus,
  getSettlementTransitionResult,
  hasPaymentContact,
  isPositivePaiseAmount,
  normalizePaymentContacts,
} from "../src/lib/settlement-workflow.ts";
import { createUpiPaymentUri } from "../src/lib/upi-payment.ts";
import { isTripCompleted } from "../src/lib/trip-lifecycle.ts";

const now = new Date("2026-12-23T12:00:00.000Z");
const beforeTripEnd = new Date("2026-12-31T00:00:00.000Z");
const afterTripEnd = new Date("2026-12-20T00:00:00.000Z");

test("active trips allow flexible partial payments between members", () => {
  assert.equal(isTripCompleted("ongoing", beforeTripEnd, now), false);
  assert.equal(isPositivePaiseAmount(125), true);
  assert.equal(
    canCreateTripSettlement(false, null, "sender", "any-member", 125),
    true,
  );
  assert.equal(isPositivePaiseAmount(0), false);
  assert.equal(isPositivePaiseAmount(1.5), false);
});

test("members cannot be removed while balances or pending settlements remain", () => {
  assert.equal(canRemoveTripMember(0, false), true);
  assert.equal(canRemoveTripMember(1, false), false);
  assert.equal(canRemoveTripMember(-1, false), false);
  assert.equal(canRemoveTripMember(0, true), false);
  assert.equal(canRemoveTripMember(Number.MAX_SAFE_INTEGER + 1, false), false);
});

test("final bill minimizes transactions and supports multiple recipients", () => {
  const plan = calculateSettlementPlan([
    { userId: "aman", netPosition: -15000 },
    { userId: "aryan", netPosition: 10000 },
    { userId: "keshav", netPosition: 5000 },
  ]);

  assert.equal(plan.balanced, true);
  assert.deepEqual(plan.obligations, [
    { fromUser: "aman", toUser: "aryan", amount: 10000 },
    { fromUser: "aman", toUser: "keshav", amount: 5000 },
  ]);
  assert.equal(plan.obligations.length, 2);
  assert.equal(
    canCreateTripSettlement(true, plan, "aman", "aryan", 4000),
    true,
  );
  assert.equal(
    canCreateTripSettlement(true, plan, "aman", "aryan", 10001),
    false,
  );
});

test("settlement plan does not produce duplicate obligations", () => {
  const plan = calculateSettlementPlan([
    { userId: "a", netPosition: -10000 },
    { userId: "b", netPosition: -5000 },
    { userId: "c", netPosition: 7500 },
    { userId: "d", netPosition: 7500 },
  ]);
  const pairs = plan.obligations.map(
    (obligation) => `${obligation.fromUser}:${obligation.toUser}`,
  );

  assert.equal(plan.balanced, true);
  assert.equal(new Set(pairs).size, pairs.length);
  assert.ok(plan.obligations.length <= 3);
});

test("settlement plans support dynamic groups from three to one hundred members", () => {
  for (const memberCount of [3, 4, 8, 10, 100]) {
    const balances = Array.from({ length: memberCount }, (_, index) => ({
      userId: `member-${index}`,
      netPosition:
        index === memberCount - 1
          ? 0
          : index % 2 === 0
            ? -(index + 1) * 101
            : (index + 1) * 101,
    }));
    balances[memberCount - 1].netPosition = -balances
      .slice(0, -1)
      .reduce((total, member) => total + member.netPosition, 0);

    const plan = calculateSettlementPlan(balances);
    const expectedTotal = balances
      .filter((member) => member.netPosition < 0)
      .reduce((total, member) => total - member.netPosition, 0);
    const outgoing = new Map();
    const incoming = new Map();
    const pairs = new Set();

    assert.equal(plan.balanced, true, `${memberCount} members should balance`);
    for (const obligation of plan.obligations) {
      const pair = `${obligation.fromUser}:${obligation.toUser}`;
      assert.notEqual(obligation.fromUser, obligation.toUser);
      assert.equal(pairs.has(pair), false, `duplicate transfer for ${pair}`);
      assert.equal(Number.isSafeInteger(obligation.amount), true);
      assert.ok(obligation.amount > 0);
      pairs.add(pair);
      outgoing.set(
        obligation.fromUser,
        (outgoing.get(obligation.fromUser) ?? 0) + obligation.amount,
      );
      incoming.set(
        obligation.toUser,
        (incoming.get(obligation.toUser) ?? 0) + obligation.amount,
      );
    }

    assert.equal(
      plan.obligations.reduce((total, item) => total + item.amount, 0),
      expectedTotal,
    );
    for (const member of balances) {
      assert.equal(
        outgoing.get(member.userId) ?? 0,
        Math.max(0, -member.netPosition),
      );
      assert.equal(
        incoming.get(member.userId) ?? 0,
        Math.max(0, member.netPosition),
      );
    }
    const debtorCount = balances.filter(
      (member) => member.netPosition < 0,
    ).length;
    const creditorCount = balances.filter(
      (member) => member.netPosition > 0,
    ).length;
    assert.ok(
      plan.obligations.length <= debtorCount + creditorCount - 1,
      "the plan should not add unnecessary circular transfers",
    );
  }
});

test("duplicate user IDs cannot create self-payments", () => {
  const plan = calculateSettlementPlan([
    { userId: "same-member", netPosition: -100 },
    { userId: "same-member", netPosition: 100 },
  ]);

  assert.equal(plan.balanced, false);
  assert.deepEqual(plan.obligations, []);
});

test("exact debtor-creditor matches avoid split payments", () => {
  const plan = calculateSettlementPlan([
    { userId: "a", netPosition: -600 },
    { userId: "b", netPosition: -400 },
    { userId: "c", netPosition: -400 },
    { userId: "d", netPosition: 800 },
    { userId: "e", netPosition: 600 },
  ]);

  assert.equal(plan.balanced, true);
  assert.equal(plan.obligations.length, 3);
  assert.deepEqual(plan.obligations, [
    { fromUser: "a", toUser: "e", amount: 600 },
    { fromUser: "b", toUser: "d", amount: 400 },
    { fromUser: "c", toUser: "d", amount: 400 },
  ]);
});

test("completed trip payments can be partial and then fully clear the bill", () => {
  const originalBalances = [
    { userId: "aman", netPosition: -15000 },
    { userId: "aryan", netPosition: 10000 },
    { userId: "keshav", netPosition: 5000 },
  ];
  assert.equal(isTripCompleted("completed", beforeTripEnd, now), true);
  assert.equal(isTripCompleted("ongoing", afterTripEnd, now), true);
  assert.equal(
    canConfirmFinalSettlement(originalBalances, "aman", "aryan", 4000),
    true,
  );

  const afterPartial = applySettlementAdjustments(
    originalBalances.map((member) => ({
      userId: member.userId,
      netPosition: member.netPosition,
    })),
    [
      {
        fromUser: "aman",
        toUser: "aryan",
        amount: 4000,
        status: "completed",
      },
    ],
  ).map((member) => ({
    userId: member.userId,
    netPosition: member.adjustedNetPosition,
  }));
  const partialPlan = calculateSettlementPlan(afterPartial);

  assert.deepEqual(
    afterPartial.map((member) => member.netPosition),
    [-11000, 6000, 5000],
  );
  assert.equal(
    canConfirmFinalSettlement(afterPartial, "aman", "aryan", 6000),
    true,
  );
  assert.equal(
    canConfirmFinalSettlement(afterPartial, "aman", "aryan", 6001),
    false,
  );
  assert.deepEqual(partialPlan.obligations, [
    { fromUser: "aman", toUser: "aryan", amount: 6000 },
    { fromUser: "aman", toUser: "keshav", amount: 5000 },
  ]);

  const afterFull = applySettlementAdjustments(
    afterPartial.map((member) => ({
      userId: member.userId,
      netPosition: member.netPosition,
    })),
    [
      {
        fromUser: "aman",
        toUser: "aryan",
        amount: 6000,
        status: "completed",
      },
      {
        fromUser: "aman",
        toUser: "keshav",
        amount: 5000,
        status: "completed",
      },
    ],
  ).map((member) => ({
    userId: member.userId,
    netPosition: member.adjustedNetPosition,
  }));
  assert.deepEqual(
    afterFull.map((member) => member.netPosition),
    [0, 0, 0],
  );
  assert.deepEqual(calculateSettlementPlan(afterFull).obligations, []);
});

test("completed settlements are applied once; pending, rejected, and cancelled records are ignored", () => {
  const originalBalances = [
    { userId: "sender", netPosition: -10000 },
    { userId: "recipient", netPosition: 10000 },
  ];
  const completedPayments = [
    {
      fromUser: "sender",
      toUser: "recipient",
      amount: 2500,
      status: "completed",
    },
  ];
  const adjusted = applySettlementAdjustments(
    originalBalances,
    [
      ...completedPayments,
      {
        fromUser: "sender",
        toUser: "recipient",
        amount: 4000,
        status: "pending",
      },
      {
        fromUser: "sender",
        toUser: "recipient",
        amount: 1000,
        status: "rejected",
      },
      {
        fromUser: "sender",
        toUser: "recipient",
        amount: 500,
        status: "cancelled",
      },
    ],
  );

  assert.deepEqual(
    adjusted.map((member) => member.adjustedNetPosition),
    [-7500, 7500],
  );
  assert.deepEqual(
    calculateSettlementPlan(
      adjusted.map((member) => ({
        userId: member.userId,
        netPosition: member.adjustedNetPosition,
      })),
    ).obligations,
    [{ fromUser: "sender", toUser: "recipient", amount: 7500 }],
  );
});

test("pending, rejected, and cancelled payments do not reduce balances", () => {
  const members = [
    { userId: "sender", netPosition: -10000 },
    { userId: "recipient", netPosition: 10000 },
  ];
  const adjusted = applySettlementAdjustments(members, [
    {
      fromUser: "sender",
      toUser: "recipient",
      amount: 3000,
      status: "pending",
    },
    {
      fromUser: "sender",
      toUser: "recipient",
      amount: 2500,
      status: "rejected",
    },
    {
      fromUser: "sender",
      toUser: "recipient",
      amount: 1000,
      status: "cancelled",
    },
  ]);

  assert.deepEqual(
    adjusted.map((member) => member.adjustedNetPosition),
    [-10000, 10000],
  );
});

test("only the correct participant can confirm, reject, or cancel pending payments", () => {
  for (const action of ["confirm", "reject"]) {
    assert.equal(
      getSettlementTransitionResult(
        "pending",
        "sender",
        "recipient",
        "recipient",
        action,
      ),
      "allowed",
    );
    assert.equal(
      getSettlementTransitionResult(
        "pending",
        "sender",
        "recipient",
        "sender",
        action,
      ),
      "forbidden",
    );
  }
  assert.equal(
    getSettlementTransitionResult(
      "pending",
      "sender",
      "recipient",
      "sender",
      "cancel",
    ),
    "allowed",
  );
  assert.equal(
    getSettlementTransitionResult(
      "pending",
      "sender",
      "recipient",
      "recipient",
      "cancel",
    ),
    "forbidden",
  );
  assert.equal(
    getSettlementTransitionResult(
      "completed",
      "sender",
      "recipient",
      "recipient",
      "confirm",
    ),
    "invalid-status",
  );
  assert.equal(
    getSettlementTransitionResult(
      "rejected",
      "sender",
      "recipient",
      "recipient",
      "reject",
    ),
    "invalid-status",
  );
  assert.equal(
    getSettlementTransitionResult(
      "cancelled",
      "sender",
      "recipient",
      "sender",
      "cancel",
    ),
    "invalid-status",
  );
  assert.equal(getSettlementActionStatus("confirm"), "completed");
  assert.equal(getSettlementActionStatus("reject"), "rejected");
  assert.equal(getSettlementActionStatus("cancel"), "cancelled");
});

test("payment privacy controls whether payment information is accessible", () => {
  assert.equal(canViewPaymentInformation("private", false), false);
  assert.equal(canViewPaymentInformation("private", true), false);
  assert.equal(canViewPaymentInformation("trip_members", false), true);
  assert.equal(canViewPaymentInformation("receiving_only", false), false);
  assert.equal(canViewPaymentInformation("receiving_only", true), true);
});

test("payment details include available UPI, generated QR, phone, and exact amount", async () => {
  const contacts = normalizePaymentContacts("aman@upi", " +911234567890 ");
  assert.deepEqual(contacts, {
    upiId: "aman@upi",
    mobileNumber: "+911234567890",
  });
  assert.deepEqual(
    normalizePaymentContacts(null, " +911234567890 "),
    { upiId: null, mobileNumber: "+911234567890" },
  );
  assert.equal(
    hasPaymentContact(normalizePaymentContacts(null, "+911234567890")),
    true,
  );
  assert.equal(hasPaymentContact(contacts), true);
  assert.equal(hasPaymentContact(normalizePaymentContacts(null, null)), false);

  const paymentUri = createUpiPaymentUri(
    contacts.upiId,
    "Aman",
    12550,
  );
  const uri = new URL(paymentUri);
  assert.equal(uri.searchParams.get("am"), "125.50");
  assert.equal(uri.searchParams.get("cu"), "INR");

  const qrCodeDataUrl = await QRCode.toDataURL(paymentUri);
  const payload = buildPaymentInfoPayload(
    contacts,
    qrCodeDataUrl,
    paymentUri,
    12550,
    "INR",
  );
  assert.equal(payload.upiId, "aman@upi");
  assert.equal(payload.mobileNumber, "+911234567890");
  assert.match(payload.qrCodeDataUrl, /^data:image\/png;base64,/);
  assert.equal(payload.amountPaise, 12550);
  assert.equal(payload.currency, "INR");
});
