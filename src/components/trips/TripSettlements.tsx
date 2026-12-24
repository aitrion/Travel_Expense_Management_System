"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  calculateSettlementPlan,
  type SettlementObligation,
} from "@/lib/settlement-workflow";
import { parseAmountToPaise } from "@/lib/expense-splits";

type SettlementStatus = "pending" | "completed" | "cancelled" | "rejected";

type SettlementRecord = {
  id: string;
  fromUser: { userId: string; name: string };
  toUser: { userId: string; name: string };
  amount: number;
  status: SettlementStatus;
  note: string;
  date: string;
};

type PaymentInfo = {
  upiId: string | null;
  mobileNumber: string | null;
  qrCodeDataUrl: string | null;
  paymentUri: string | null;
};

type MemberBalance = {
  userId: string;
  name: string;
  isActiveMember: boolean;
  adjustedNetPosition: number;
};

type Props = {
  tripId: string;
  currency: string;
  viewerId: string;
  members: MemberBalance[];
  membersLoading: boolean;
  canChangeSettlements: boolean;
  isFinalSettlement: boolean;
  onChanged: () => void;
};

function formatMoney(amountPaise: number, currency: string): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amountPaise / 100);
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}

function toMoneyInput(amountPaise: number): string {
  return `${Math.floor(amountPaise / 100)}.${String(amountPaise % 100).padStart(2, "0")}`;
}

const STATUS_CLASSES: Record<SettlementStatus, string> = {
  pending: "bg-amber-50 text-amber-800",
  completed: "bg-emerald-50 text-emerald-800",
  cancelled: "bg-slate-100 text-slate-700",
  rejected: "bg-red-50 text-red-800",
};

export default function TripSettlements({
  tripId,
  currency,
  viewerId,
  members,
  membersLoading,
  canChangeSettlements,
  isFinalSettlement,
  onChanged,
}: Props) {
  const [settlements, setSettlements] = useState<SettlementRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [recipientId, setRecipientId] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [finalObligationAmount, setFinalObligationAmount] =
    useState<number | null>(null);
  const [pendingSettlementId, setPendingSettlementId] = useState("");
  const [paymentInfo, setPaymentInfo] = useState<{
    recipientId: string;
    amountPaise: number;
    settlementId: string | null;
    info: PaymentInfo;
  } | null>(null);
  const [requiresPendingSettlement, setRequiresPendingSettlement] =
    useState(false);
  const [paymentInfoError, setPaymentInfoError] = useState("");
  const [paymentInfoLoading, setPaymentInfoLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    async function loadSettlements() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/trips/${tripId}/settlements`, {
          cache: "no-store",
        });
        const result = (await response.json()) as {
          settlements?: SettlementRecord[];
          error?: string;
        };
        if (!response.ok || !result.settlements) {
          throw new Error(result.error ?? "We could not load settlements.");
        }
        if (active) setSettlements(result.settlements);
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "We could not load settlements.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadSettlements();
    return () => {
      active = false;
    };
  }, [tripId, refreshVersion]);

  const otherActiveMembers = members.filter(
    (member) => member.isActiveMember && member.userId !== viewerId,
  );
  const activeMembers = members.filter((member) => member.isActiveMember);
  const finalPlan = calculateSettlementPlan(
    activeMembers
      .map((member) => ({
        userId: member.userId,
        netPosition: member.adjustedNetPosition,
      })),
  );
  const selectedRecipient = members.find(
    (member) => member.userId === recipientId,
  );
  const amountPaise = parseAmountToPaise(amount);
  const selectedPaymentInfo =
    paymentInfo &&
    paymentInfo.recipientId === recipientId &&
    paymentInfo.amountPaise === amountPaise &&
    paymentInfo.settlementId === (pendingSettlementId || null)
      ? paymentInfo.info
      : null;
  const canRecordAmount =
    amountPaise !== null &&
    amountPaise > 0 &&
    (!isFinalSettlement ||
      (finalObligationAmount !== null &&
        amountPaise <= finalObligationAmount));

  function clearPaymentDetails() {
    setPaymentInfo(null);
    setRequiresPendingSettlement(false);
    setPaymentInfoError("");
    setPendingSettlementId("");
  }

  async function loadPaymentInfo(
    targetUserId: string,
    targetAmountPaise: number,
    settlementId?: string,
  ) {
    setPaymentInfoLoading(true);
    setPaymentInfo(null);
    setPaymentInfoError("");
    setRequiresPendingSettlement(false);
    const query = new URLSearchParams();
    if (settlementId) query.set("settlementId", settlementId);
    else query.set("amountPaise", String(targetAmountPaise));

    try {
      const response = await fetch(
        `/api/trips/${tripId}/members/${targetUserId}/payment?${query.toString()}`,
        { cache: "no-store" },
      );
      const result = (await response.json()) as {
        paymentInfo?: PaymentInfo;
        requiresPendingSettlement?: boolean;
        error?: string;
      };
      if (!response.ok || !result.paymentInfo) {
        setRequiresPendingSettlement(
          result.requiresPendingSettlement === true,
        );
        setPaymentInfoError(
          result.error ??
            "Payment details are unavailable. The member may not have added them or their privacy setting may prevent access.",
        );
        return false;
      }
      setPaymentInfo({
        recipientId: targetUserId,
        amountPaise: targetAmountPaise,
        settlementId: settlementId ?? null,
        info: result.paymentInfo,
      });
      return true;
    } catch {
      setPaymentInfoError("We could not load payment details right now.");
      return false;
    } finally {
      setPaymentInfoLoading(false);
    }
  }

  function selectRecipient(userId: string) {
    setRecipientId(userId);
    setFinalObligationAmount(null);
    clearPaymentDetails();
  }

  async function createPendingSettlement(
    targetUserId: string,
    targetAmountPaise: number,
    options: { loadDetailsAfterCreate?: boolean } = {},
  ) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/trips/${tripId}/settlements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          toUser: targetUserId,
          amount: targetAmountPaise,
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });
      const result = (await response.json()) as {
        settlementId?: string;
        error?: string;
      };
      if (!response.ok || !result.settlementId) {
        throw new Error(result.error ?? "We could not record this payment.");
      }
      setPendingSettlementId(result.settlementId);
      setNotice(
        options.loadDetailsAfterCreate
          ? "Pending payment started to show the recipient's details. Send the payment before they confirm receipt; cancel it if you do not send it."
          : "Payment recorded as pending. The recipient can confirm receipt after receiving it.",
      );
      setRefreshVersion((version) => version + 1);
      onChanged();
      if (options.loadDetailsAfterCreate) {
        await loadPaymentInfo(
          targetUserId,
          targetAmountPaise,
          result.settlementId,
        );
      }
      return result.settlementId;
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "We could not record this payment right now.",
      );
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!recipientId || amountPaise === null || amountPaise <= 0) {
      setError("Choose a recipient and enter a positive payment amount.");
      return;
    }
    if (isFinalSettlement && !canRecordAmount) {
      setError(
        "A final-trip payment cannot exceed the remaining amount on this bill.",
      );
      return;
    }
    if (pendingSettlementId) {
      setError("This payment is already pending recipient confirmation.");
      return;
    }
    await createPendingSettlement(recipientId, amountPaise);
  }

  async function showSelectedPaymentInfo() {
    if (!recipientId || amountPaise === null || amountPaise <= 0) {
      setPaymentInfoError("Choose a recipient and enter an amount first.");
      return;
    }
    await loadPaymentInfo(
      recipientId,
      amountPaise,
      pendingSettlementId || undefined,
    );
  }

  async function beginFinalObligation(obligation: SettlementObligation) {
    const recipient = members.find(
      (member) => member.userId === obligation.toUser,
    );
    setRecipientId(obligation.toUser);
    setAmount(toMoneyInput(obligation.amount));
    setNote("");
    setFinalObligationAmount(obligation.amount);
    setNotice("");
    setError("");
    setPaymentInfoError("");
    setRequiresPendingSettlement(false);
    setPaymentInfo(null);
    setPendingSettlementId("");
    if (recipient) {
      await loadPaymentInfo(
        recipient.userId,
        obligation.amount,
      );
    }
  }

  async function viewPendingPayment(settlement: SettlementRecord) {
    setRecipientId(settlement.toUser.userId);
    setAmount(toMoneyInput(settlement.amount));
    setFinalObligationAmount(
      isFinalSettlement ? settlement.amount : null,
    );
    setPendingSettlementId(settlement.id);
    setNotice("");
    await loadPaymentInfo(
      settlement.toUser.userId,
      settlement.amount,
      settlement.id,
    );
  }

  async function updateSettlement(
    settlement: SettlementRecord,
    action: "cancel" | "confirm" | "reject",
  ) {
    setBusyId(settlement.id);
    setError("");
    setNotice("");
    const endpoint =
      action === "confirm"
        ? `/api/trips/${tripId}/settlements/${settlement.id}/confirm`
        : action === "reject"
          ? `/api/trips/${tripId}/settlements/${settlement.id}/reject`
          : `/api/trips/${tripId}/settlements/${settlement.id}`;
    try {
      const response = await fetch(endpoint, {
        method: action === "cancel" ? "PATCH" : "POST",
        ...(action === "cancel"
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ status: "cancelled" }),
            }
          : {}),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(
          result.error ??
            (action === "confirm"
              ? "We could not confirm this payment."
              : action === "reject"
                ? "We could not reject this payment."
                : "We could not cancel this payment."),
        );
      }
      setNotice(
        action === "confirm"
          ? "Payment confirmed."
          : action === "reject"
            ? "Payment rejected. Your balance has not changed."
            : "Payment cancelled.",
      );
      setPaymentInfo(null);
      setRecipientId("");
      setAmount("");
      setFinalObligationAmount(null);
      setPendingSettlementId("");
      setRefreshVersion((version) => version + 1);
      onChanged();
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : "We could not update this payment right now.",
      );
    } finally {
      setBusyId("");
    }
  }

  async function copyValue(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(`${label} copied.`);
    } catch {
      setError(`Could not copy the ${label.toLowerCase()}.`);
    }
  }

  const pendingForPair = (fromUser: string, toUser: string) =>
    settlements
      .filter(
        (settlement) =>
          settlement.status === "pending" &&
          settlement.fromUser.userId === fromUser &&
          settlement.toUser.userId === toUser,
      )
      .reduce((total, settlement) => total + settlement.amount, 0);

  const obligationsToPay = finalPlan.obligations.filter(
    (obligation) => obligation.fromUser === viewerId,
  );
  const obligationsToReceive = finalPlan.obligations.filter(
    (obligation) => obligation.toUser === viewerId,
  );

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">
          {isFinalSettlement ? "Final settlement bill" : "Settlements"}
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          {isFinalSettlement
            ? "This bill uses the final expense balances. Completed payments reduce what remains; pending, rejected, and cancelled payments do not."
            : "Choose any active trip member and record a full or partial payment. Recipients confirm or reject receipt."}
        </p>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </p>
      )}

      {isFinalSettlement ? (
        <div className="mt-5 space-y-5">
          {membersLoading ? (
            <p
              role="status"
              className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600"
            >
              Loading final member balances...
            </p>
          ) : activeMembers.length === 0 ? (
            <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
              No active member balances are available.
            </p>
          ) : !finalPlan.balanced ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              A complete bill cannot be calculated from active members alone.
              Review balances for former members before settling the trip.
            </p>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                <section className="rounded-xl bg-amber-50 p-4">
                  <h3 className="font-semibold text-amber-950">
                    You need to pay
                  </h3>
                  {obligationsToPay.length === 0 ? (
                    <p className="mt-2 text-sm text-amber-900">
                      You have no outstanding payments.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-2 text-sm">
                      {obligationsToPay.map((obligation) => {
                        const recipient = members.find(
                          (member) => member.userId === obligation.toUser,
                        );
                        return (
                          <li
                            key={`${obligation.fromUser}-${obligation.toUser}`}
                            className="flex items-center justify-between gap-3"
                          >
                            <span>{recipient?.name ?? "Trip member"}</span>
                            <strong>
                              {formatMoney(obligation.amount, currency)}
                            </strong>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
                <section className="rounded-xl bg-emerald-50 p-4">
                  <h3 className="font-semibold text-emerald-950">
                    You should receive
                  </h3>
                  {obligationsToReceive.length === 0 ? (
                    <p className="mt-2 text-sm text-emerald-900">
                      No payments are due to you.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-2 text-sm">
                      {obligationsToReceive.map((obligation) => {
                        const sender = members.find(
                          (member) => member.userId === obligation.fromUser,
                        );
                        return (
                          <li
                            key={`${obligation.fromUser}-${obligation.toUser}`}
                            className="flex items-center justify-between gap-3"
                          >
                            <span>{sender?.name ?? "Trip member"}</span>
                            <strong>
                              {formatMoney(obligation.amount, currency)}
                            </strong>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </div>

              <div>
                <h3 className="font-semibold text-slate-900">
                  Trip-wide payment plan
                </h3>
                {finalPlan.obligations.length === 0 ? (
                  <p className="mt-2 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">
                    All active member balances are settled.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-100 px-4">
                    {finalPlan.obligations.map((obligation) => {
                      const sender = members.find(
                        (member) => member.userId === obligation.fromUser,
                      );
                      const recipient = members.find(
                        (member) => member.userId === obligation.toUser,
                      );
                      const pending = pendingForPair(
                        obligation.fromUser,
                        obligation.toUser,
                      );
                      return (
                        <li
                          key={`${obligation.fromUser}-${obligation.toUser}`}
                          className="flex flex-wrap items-center justify-between gap-3 py-3"
                        >
                          <div className="text-sm text-slate-700">
                            <span className="font-semibold">
                              {sender?.name ?? "Trip member"}
                            </span>{" "}
                            pays{" "}
                            <span className="font-semibold">
                              {recipient?.name ?? "Trip member"}
                            </span>
                            <span className="ml-2 font-semibold text-slate-900">
                              {formatMoney(obligation.amount, currency)}
                            </span>
                            {pending > 0 && (
                              <span className="mt-1 block text-xs text-amber-800">
                                {formatMoney(pending, currency)} pending
                                confirmation; not yet deducted.
                              </span>
                            )}
                          </div>
                          {canChangeSettlements &&
                            obligation.fromUser === viewerId && (
                              <button
                                type="button"
                                onClick={() =>
                                  void beginFinalObligation(obligation)
                                }
                                className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                              >
                                Pay
                              </button>
                            )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="mt-5">
          <h3 className="font-semibold text-slate-900">
            Current outstanding balances
          </h3>
          {members.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">
              No member balances are available.
            </p>
          ) : (
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {members.map((member) => (
                <li
                  key={member.userId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-sm"
                >
                  <span className="text-slate-700">
                    {member.name}
                    {!member.isActiveMember && (
                      <span className="ml-1 text-xs text-slate-500">
                        (former member)
                      </span>
                    )}
                  </span>
                  <span className="font-semibold text-slate-900">
                    {member.adjustedNetPosition > 0
                      ? "Net receivable "
                      : member.adjustedNetPosition < 0
                        ? "Net payable "
                        : "Settled "}
                    {formatMoney(
                      Math.abs(member.adjustedNetPosition),
                      currency,
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {canChangeSettlements &&
        (isFinalSettlement
          ? recipientId && finalObligationAmount !== null
          : otherActiveMembers.length > 0) && (
          <form
            onSubmit={submitPayment}
            className="mt-5 space-y-4 rounded-xl bg-slate-50 p-4"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm text-slate-700">
                <span className="mb-1 block font-medium">Pay to</span>
                {isFinalSettlement ? (
                  <div className="flex h-10 items-center rounded-lg border border-slate-300 bg-white px-3">
                    {selectedRecipient?.name ?? "Trip member"}
                  </div>
                ) : (
                  <select
                    required
                    value={recipientId}
                    disabled={Boolean(pendingSettlementId)}
                    onChange={(event) => selectRecipient(event.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
                  >
                    <option value="">Choose a member</option>
                    {otherActiveMembers.map((member) => (
                      <option key={member.userId} value={member.userId}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                )}
              </label>
              <label className="text-sm text-slate-700">
                <span className="mb-1 block font-medium">
                  Amount ({currency})
                  {finalObligationAmount !== null &&
                    ` · up to ${formatMoney(finalObligationAmount, currency)}`}
                </span>
                <input
                  required
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  disabled={Boolean(pendingSettlementId)}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    setPaymentInfo(null);
                    setPaymentInfoError("");
                    setRequiresPendingSettlement(false);
                  }}
                  placeholder="0.00"
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
                />
              </label>
              {!isFinalSettlement && (
                <label className="text-sm text-slate-700 sm:col-span-2">
                  <span className="mb-1 block font-medium">Note (optional)</span>
                  <input
                    type="text"
                    value={note}
                    maxLength={500}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="Payment note"
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
                  />
                </label>
              )}
            </div>

            {isFinalSettlement && (
              <p className="text-sm text-slate-600">
                Remaining bill:{" "}
                <strong>
                  {finalObligationAmount === null
                    ? "--"
                    : formatMoney(finalObligationAmount, currency)}
                </strong>
                . You can pay it in multiple parts.
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void showSelectedPaymentInfo()}
                disabled={
                  paymentInfoLoading ||
                  !recipientId ||
                  amountPaise === null ||
                  amountPaise <= 0
                }
                className="rounded-lg border border-indigo-200 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-60"
              >
                {paymentInfoLoading
                  ? "Loading payment details..."
                  : "View payment details"}
              </button>
              <button
                type="submit"
                disabled={
                  saving ||
                  Boolean(pendingSettlementId) ||
                  !recipientId ||
                  !canRecordAmount
                }
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {saving
                  ? "Recording..."
                  : selectedPaymentInfo
                    ? "I have paid — record as pending"
                    : "Record payment as pending"}
              </button>
            </div>

            {requiresPendingSettlement && !pendingSettlementId && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <p>{paymentInfoError}</p>
                <button
                  type="button"
                  onClick={() => {
                    if (recipientId && amountPaise !== null) {
                      void createPendingSettlement(
                        recipientId,
                        amountPaise,
                        { loadDetailsAfterCreate: true },
                      );
                    }
                  }}
                  disabled={saving || !canRecordAmount}
                  className="mt-2 rounded-lg bg-amber-700 px-3 py-2 font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                >
                  Record pending payment to view details
                </button>
              </div>
            )}

            {paymentInfoError && !requiresPendingSettlement && (
              <p role="status" className="text-sm text-amber-800">
                {paymentInfoError}
              </p>
            )}

            {pendingSettlementId && (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                This payment is pending recipient confirmation. Cancel it from
                payment history if you did not send the payment.
              </p>
            )}

            {selectedPaymentInfo && (
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <h3 className="font-semibold text-slate-900">
                  Payment details for {selectedRecipient?.name ?? "recipient"}
                </h3>
                <p className="mt-1 text-sm text-slate-600">
                  Exact payment amount:{" "}
                  <strong className="text-slate-900">
                    {formatMoney(amountPaise ?? 0, currency)}
                  </strong>
                </p>
                <div className="mt-3 flex flex-wrap items-start gap-5">
                  {selectedPaymentInfo.qrCodeDataUrl && (
                    <div className="text-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={selectedPaymentInfo.qrCodeDataUrl}
                        alt={`Amount-specific UPI QR code for ${selectedRecipient?.name ?? "recipient"}`}
                        width={160}
                        height={160}
                        className="h-40 w-40 rounded bg-slate-50"
                      />
                      <p className="mt-1 text-xs text-slate-500">
                        Scan to pay
                      </p>
                    </div>
                  )}
                  <div className="min-w-[220px] flex-1 space-y-3 text-sm">
                    {selectedPaymentInfo.upiId && (
                      <div>
                        <p className="text-slate-500">UPI ID</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="break-all text-slate-900">
                            {selectedPaymentInfo.upiId}
                          </strong>
                          <button
                            type="button"
                            onClick={() =>
                              void copyValue(
                                selectedPaymentInfo.upiId!,
                                "UPI ID",
                              )
                            }
                            className="rounded border border-indigo-200 px-2 py-1 text-xs font-semibold text-indigo-700"
                          >
                            Copy
                          </button>
                        </div>
                      </div>
                    )}
                    {selectedPaymentInfo.mobileNumber && (
                      <div>
                        <p className="text-slate-500">Registered phone</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-slate-900">
                            {selectedPaymentInfo.mobileNumber}
                          </strong>
                          <button
                            type="button"
                            onClick={() =>
                              void copyValue(
                                selectedPaymentInfo.mobileNumber!,
                                "phone number",
                              )
                            }
                            className="rounded border border-indigo-200 px-2 py-1 text-xs font-semibold text-indigo-700"
                          >
                            Copy
                          </button>
                        </div>
                      </div>
                    )}
                    {selectedPaymentInfo.paymentUri && (
                      <a
                        href={selectedPaymentInfo.paymentUri}
                        className="inline-flex rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-700"
                      >
                        Pay with UPI app
                      </a>
                    )}
                  </div>
                </div>
              </div>
            )}
          </form>
        )}

      {isFinalSettlement &&
        canChangeSettlements &&
        !recipientId &&
        finalPlan.obligations.some(
          (obligation) => obligation.fromUser === viewerId,
        ) && (
          <p className="mt-3 text-sm text-slate-600">
            Select Pay beside a bill item to view the recipient&apos;s payment
            details or make a partial payment.
          </p>
        )}

      {canChangeSettlements &&
        !isFinalSettlement &&
        otherActiveMembers.length === 0 && (
          <p className="mt-5 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
            Another active trip member is required to record a payment.
          </p>
        )}

      <div className="mt-6">
        <h3 className="font-semibold text-slate-900">Payment history</h3>
        {loading ? (
          <p role="status" className="mt-3 text-sm text-slate-600">
            Loading settlements...
          </p>
        ) : settlements.length === 0 ? (
          <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-600">
            No payments have been recorded for this trip.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {settlements.map((settlement) => {
              const isSender = settlement.fromUser.userId === viewerId;
              const isRecipient = settlement.toUser.userId === viewerId;

              return (
                <li key={settlement.id} className="py-4 first:pt-1">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">
                        {settlement.status === "pending"
                          ? `${settlement.fromUser.name} recorded a payment to`
                          : `${settlement.fromUser.name} paid`}{" "}
                        {settlement.toUser.name}
                      </p>
                      <p className="mt-1 text-sm text-slate-500">
                        {formatDate(settlement.date)}
                        {settlement.note ? ` · ${settlement.note}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-slate-900">
                        {formatMoney(settlement.amount, currency)}
                      </strong>
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${STATUS_CLASSES[settlement.status]}`}
                      >
                        {settlement.status}
                      </span>
                    </div>
                  </div>

                  {settlement.status === "pending" && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {isSender && canChangeSettlements && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void viewPendingPayment(settlement)
                            }
                            className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                          >
                            View payment details
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void updateSettlement(settlement, "cancel")
                            }
                            disabled={busyId === settlement.id}
                            className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                          >
                            {busyId === settlement.id
                              ? "Updating..."
                              : "Cancel payment"}
                          </button>
                        </>
                      )}
                      {isRecipient && canChangeSettlements && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void updateSettlement(settlement, "confirm")
                            }
                            disabled={busyId === settlement.id}
                            className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            {busyId === settlement.id
                              ? "Updating..."
                              : "Confirm receipt"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void updateSettlement(settlement, "reject")
                            }
                            disabled={busyId === settlement.id}
                            className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                          >
                            Reject payment
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
