import assert from "node:assert/strict";
import test from "node:test";
import {
  areTripMembersSelected,
  canCreateExpense,
  canModifyExpense,
  calculateCustomShares,
  calculateEqualShares,
  parseAmountToPaise,
} from "../src/lib/expense-splits.ts";

const members = ["A", "B", "C", "D", "E", "F", "G", "H"];

test("Sprite and car shares preserve participant-specific totals", () => {
  const sprite = calculateEqualShares(60000, members.slice(0, 6));
  const car = calculateEqualShares(400000, members);
  const totals = new Map(members.map((member) => [member, 0]));

  assert.deepEqual(
    sprite.map(({ userId }) => userId),
    members.slice(0, 6),
  );
  assert.deepEqual(
    sprite.map(({ shareAmount }) => shareAmount),
    [10000, 10000, 10000, 10000, 10000, 10000],
  );
  assert.deepEqual(
    car.map(({ shareAmount }) => shareAmount),
    [50000, 50000, 50000, 50000, 50000, 50000, 50000, 50000],
  );
  for (const share of [...sprite, ...car]) {
    totals.set(share.userId, totals.get(share.userId) + share.shareAmount);
  }

  assert.deepEqual(
    members.map((member) => totals.get(member)),
    [60000, 60000, 60000, 60000, 60000, 60000, 50000, 50000],
  );
  assert.equal([...totals.values()].reduce((sum, share) => sum + share, 0), 460000);
});

test("equal split distributes remainder paise deterministically", () => {
  const shares = calculateEqualShares(10000, ["A", "B", "C"]);
  assert.deepEqual(
    shares.map(({ shareAmount }) => shareAmount),
    [3334, 3333, 3333],
  );
  assert.equal(shares.reduce((sum, share) => sum + share.shareAmount, 0), 10000);
});

test("changing participants recalculates paise shares without coupling the payer", () => {
  const payerId = "P";
  const originalParticipants = ["A", "B", "C"];
  const updatedParticipants = ["A", "C", "D"];
  const originalShares = calculateEqualShares(101, originalParticipants);
  const updatedShares = calculateEqualShares(101, updatedParticipants);

  assert.deepEqual(
    originalShares.map(({ userId }) => userId),
    originalParticipants,
  );
  assert.deepEqual(
    originalShares.map(({ shareAmount }) => shareAmount),
    [34, 34, 33],
  );
  assert.deepEqual(
    updatedShares.map(({ userId }) => userId),
    updatedParticipants,
  );
  assert.deepEqual(
    updatedShares.map(({ shareAmount }) => shareAmount),
    [34, 34, 33],
  );
  assert.equal(updatedShares.some(({ userId }) => userId === payerId), false);
});

test("custom split accepts exact amounts and rejects an incorrect total", () => {
  assert.deepEqual(
    calculateCustomShares(10000, ["A", "B"], { A: "60", B: "40" }),
    [
      { userId: "A", shareAmount: 6000 },
      { userId: "B", shareAmount: 4000 },
    ],
  );
  assert.equal(
    calculateCustomShares(10000, ["A", "B"], { A: "60", B: "39.99" }),
    null,
  );
  assert.equal(
    calculateCustomShares(10000, ["A", "B"], { A: "-1", B: "101" }),
    null,
  );
});

test("selection requires unique active participants but not payer participation", () => {
  assert.equal(areTripMembersSelected("H", ["A", "B"], members), true);
  assert.equal(areTripMembersSelected("A", ["A", "A"], members), false);
  assert.equal(areTripMembersSelected("A", [], members), false);
  assert.equal(areTripMembersSelected("A", ["removed-user"], members), false);
  assert.equal(areTripMembersSelected("removed-user", ["A"], members), false);
});

test("expense creation and modification permissions reject unauthorized members", () => {
  assert.equal(canCreateExpense({ status: "active", canAddExpenses: true }), true);
  assert.equal(canCreateExpense({ status: "active", canAddExpenses: false }), false);
  assert.equal(canCreateExpense({ status: "removed", canAddExpenses: true }), false);
  assert.equal(canModifyExpense("creator", "creator", false), true);
  assert.equal(canModifyExpense("other", "creator", true), true);
  assert.equal(canModifyExpense("other", "creator", false), false);
});

test("money input converts to positive integer paise without floating point", () => {
  assert.equal(parseAmountToPaise("600"), 60000);
  assert.equal(parseAmountToPaise("12.34"), 1234);
  assert.equal(parseAmountToPaise("0"), null);
  assert.equal(parseAmountToPaise("1.234"), null);
});
