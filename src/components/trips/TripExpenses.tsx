"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import TripSettlements from "@/components/trips/TripSettlements";
import {
  calculateCustomShares,
  calculateEqualShares,
  parseAmountToPaise,
  parseShareAmountToPaise,
} from "@/lib/expense-splits";

type Category = "food" | "transport" | "hotel" | "shopping" | "other";
type SplitType = "equal" | "custom";

type ExpenseMember = {
  userId: string;
  name: string;
  email: string;
  avatar: string | null;
  isActiveMember: boolean;
  membershipStatus: "active" | "removed" | "historical";
  totalPaid: number;
  totalShare: number;
  netPosition: number;
  adjustedNetPosition: number;
  participatedExpenseCount: number;
  categoryShares: Record<Category, number>;
  history: {
    expenseId: string;
    title: string;
    category: Category;
    date: string;
    shareAmount: number;
  }[];
};

type ExpenseShare = {
  userId: string;
  name: string;
  email: string;
  shareAmount: number;
};

type Expense = {
  id: string;
  title: string;
  description: string;
  amount: number;
  category: Category;
  date: string;
  splitType: SplitType;
  paidBy: { userId: string; name: string; email: string };
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  shares: ExpenseShare[];
};

type ExpensesResponse = {
  expenses?: Expense[];
  members?: ExpenseMember[];
  payers?: { userId: string; name: string; amount: number }[];
  summary?: {
    totalExpenses: number;
    totalPaid: number;
    totalAllocatedShares: number;
    categoryTotals: Record<Category, number>;
  };
  error?: string;
};

type Props = {
  tripId: string;
  currency: string;
  viewerId: string;
  isAdmin: boolean;
  canAddExpenses: boolean;
  canChangeExpenses: boolean;
  canChangeSettlements: boolean;
  isFinalSettlement: boolean;
};

const CATEGORIES: { value: Category; label: string }[] = [
  { value: "food", label: "Food" },
  { value: "transport", label: "Transport" },
  { value: "hotel", label: "Hotel" },
  { value: "shopping", label: "Shopping" },
  { value: "other", label: "Other" },
];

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

export default function TripExpenses({
  tripId,
  currency,
  viewerId,
  isAdmin,
  canAddExpenses,
  canChangeExpenses,
  canChangeSettlements,
  isFinalSettlement,
}: Props) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [members, setMembers] = useState<ExpenseMember[]>([]);
  const [payers, setPayers] = useState<
    { userId: string; name: string; amount: number }[]
  >([]);
  const [summary, setSummary] =
    useState<ExpensesResponse["summary"]>(undefined);
  const [loading, setLoading] = useState(true);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [category, setCategory] = useState("");
  const [payer, setPayer] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState("");
  const expenseFormRef = useRef<HTMLDivElement>(null);
  const editingExpenseId = editingExpense?.id;

  useEffect(() => {
    let active = true;
    async function loadExpenses() {
      setLoading(true);
      setError("");
      const filters = new URLSearchParams();
      if (category) filters.set("category", category);
      if (payer) filters.set("payer", payer);
      if (from) filters.set("from", from);
      if (to) filters.set("to", to);
      if (search.trim()) filters.set("search", search.trim());
      const suffix = filters.size ? `?${filters.toString()}` : "";

      try {
        const response = await fetch(
          `/api/trips/${tripId}/expenses${suffix}`,
          { cache: "no-store" },
        );
        const result = (await response.json()) as ExpensesResponse;
        if (
          !response.ok ||
          !result.expenses ||
          !result.members ||
          !result.payers ||
          !result.summary
        ) {
          throw new Error(result.error ?? "We could not load expenses.");
        }
        if (active) {
          setExpenses(result.expenses);
          setMembers(result.members);
          setPayers(result.payers);
          setSummary(result.summary);
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "We could not load expenses.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadExpenses();
    return () => {
      active = false;
    };
  }, [tripId, category, payer, from, to, search, refreshVersion]);

  useEffect(() => {
    if (showForm && editingExpenseId) {
      expenseFormRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [showForm, editingExpenseId]);

  function startCreate() {
    setEditingExpense(null);
    setShowForm(true);
    setError("");
    setNotice("");
  }

  function startEdit(expense: Expense) {
    setEditingExpense(expense);
    setShowForm(true);
    setError("");
    setNotice("");
  }

  async function deleteExpense(expense: Expense) {
    if (
      !window.confirm(
        `Delete "${expense.title}"? Its participant shares will also be removed.`,
      )
    ) {
      return;
    }
    setBusyId(expense.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/trips/${tripId}/expenses/${expense.id}`,
        { method: "DELETE" },
      );
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "We could not delete this expense.");
        return;
      }
      setNotice("Expense deleted.");
      setRefreshVersion((version) => version + 1);
    } catch {
      setError("We could not delete this expense right now.");
    } finally {
      setBusyId("");
    }
  }

  const canEdit = (expense: Expense) =>
    canChangeExpenses &&
    (isAdmin || expense.createdBy === viewerId);

  return (
    <section className="space-y-6">
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </p>
      )}

      <section className="rounded-2xl border border-indigo-100 bg-white p-6 shadow-sm sm:p-8">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Trip Summary</h2>
          <p className="mt-1 text-sm text-slate-500">
            Totals are based on recorded expenses and participant shares.
          </p>
        </div>
        {loading || !summary ? (
          <p role="status" className="mt-5 text-sm text-slate-600">
            Loading trip summary...
          </p>
        ) : (
          <>
            <dl className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-indigo-50 p-4">
                <dt className="text-sm font-medium text-indigo-900">
                  Total Trip Expenses
                </dt>
                <dd className="mt-2 text-xl font-bold text-indigo-950">
                  {formatMoney(summary.totalExpenses, currency)}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50 p-4">
                <dt className="text-sm font-medium text-slate-700">
                  Total Amount Paid
                </dt>
                <dd className="mt-2 text-xl font-bold text-slate-950">
                  {formatMoney(summary.totalPaid, currency)}
                </dd>
              </div>
              <div className="rounded-xl bg-emerald-50 p-4">
                <dt className="text-sm font-medium text-emerald-900">
                  Total Allocated Shares
                </dt>
                <dd className="mt-2 text-xl font-bold text-emerald-950">
                  {formatMoney(summary.totalAllocatedShares, currency)}
                </dd>
              </div>
            </dl>

            <div className="mt-6 grid gap-6 md:grid-cols-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Amount paid by payer
                </h3>
                {payers.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-500">
                    No recorded payments yet.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-slate-100">
                    {payers.map((payerSummary) => (
                      <li
                        key={payerSummary.userId}
                        className="flex justify-between gap-3 py-2 text-sm"
                      >
                        <span className="text-slate-700">
                          {payerSummary.name}
                        </span>
                        <span className="font-semibold text-slate-900">
                          {formatMoney(payerSummary.amount, currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Category-wise expenses
                </h3>
                <ul className="mt-2 divide-y divide-slate-100">
                  {CATEGORIES.map((item) => (
                    <li
                      key={item.value}
                      className="flex justify-between gap-3 py-2 text-sm"
                    >
                      <span className="text-slate-700">{item.label}</span>
                      <span className="font-semibold text-slate-900">
                        {formatMoney(
                          summary.categoryTotals[item.value],
                          currency,
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </>
        )}
      </section>

      <TripSettlements
        tripId={tripId}
        currency={currency}
        viewerId={viewerId}
        members={members}
        membersLoading={loading}
        canChangeSettlements={canChangeSettlements}
        isFinalSettlement={isFinalSettlement}
        onChanged={() => setRefreshVersion((version) => version + 1)}
      />

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Expenses</h2>
            <p className="mt-1 text-sm text-slate-500">
              Each expense is shared only among its selected participants.
            </p>
          </div>
          {canAddExpenses && canChangeExpenses && (
            <button
              type="button"
              onClick={startCreate}
              className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Add expense
            </button>
          )}
        </div>

        {showForm && (
          <div ref={expenseFormRef} className="scroll-mt-6">
            <ExpenseForm
              key={editingExpense?.id ?? "new-expense"}
              tripId={tripId}
              currency={currency}
              members={members.filter((member) => member.isActiveMember)}
              initialExpense={editingExpense}
              onCancel={() => {
                setShowForm(false);
                setEditingExpense(null);
              }}
              onSaved={(message) => {
                setShowForm(false);
                setEditingExpense(null);
                setNotice(message);
                setRefreshVersion((version) => version + 1);
              }}
              setError={setError}
            />
          </div>
        )}

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-sm text-slate-700">
            <span className="mb-1 block font-medium">Category</span>
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
            >
              <option value="">All categories</option>
              {CATEGORIES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-slate-700">
            <span className="mb-1 block font-medium">Paid by</span>
            <select
              value={payer}
              onChange={(event) => setPayer(event.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
            >
              <option value="">All members</option>
              {payers.map((payerOption) => (
                <option key={payerOption.userId} value={payerOption.userId}>
                  {payerOption.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-slate-700">
            <span className="mb-1 block font-medium">From date</span>
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 px-3"
            />
          </label>
          <label className="text-sm text-slate-700">
            <span className="mb-1 block font-medium">To date</span>
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 px-3"
            />
          </label>
          <label className="text-sm text-slate-700">
            <span className="mb-1 block font-medium">Search title</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              maxLength={100}
              placeholder="Search expenses"
              className="h-10 w-full rounded-lg border border-slate-300 px-3"
            />
          </label>
        </div>

        {loading ? (
          <p role="status" className="mt-6 text-sm text-slate-600">
            Loading expenses...
          </p>
        ) : expenses.length === 0 ? (
          <p className="mt-6 rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-600">
            No expenses match these filters.
          </p>
        ) : (
          <ul className="mt-6 divide-y divide-slate-100">
            {expenses.map((expense) => (
              <li key={expense.id} className="py-5 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h3 className="break-words font-semibold text-slate-900">
                      {expense.title}
                    </h3>
                    <p className="mt-1 text-sm capitalize text-slate-500">
                      {expense.category} · {formatDate(expense.date)}
                    </p>
                    <p className="mt-2 text-sm text-slate-600">
                      Paid by {expense.paidBy.name} ·{" "}
                      {expense.shares.length} participant
                      {expense.shares.length === 1 ? "" : "s"}
                    </p>
                    {expense.description && (
                      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">
                        {expense.description}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <strong className="whitespace-nowrap text-lg text-slate-900">
                      {formatMoney(expense.amount, currency)}
                    </strong>
                    {canEdit(expense) && (
                      <>
                        <button
                          type="button"
                          onClick={() => startEdit(expense)}
                          className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteExpense(expense)}
                          disabled={busyId === expense.id}
                          className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                        >
                          {busyId === expense.id ? "Deleting..." : "Delete"}
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <details className="mt-4 rounded-lg bg-slate-50 px-4 py-3">
                  <summary className="cursor-pointer text-sm font-semibold text-indigo-700">
                    View participant shares ({expense.splitType} split)
                  </summary>
                  <ul className="mt-3 divide-y divide-slate-200">
                    {expense.shares.map((share) => (
                      <li
                        key={share.userId}
                        className="flex justify-between gap-3 py-2 text-sm"
                      >
                        <span className="text-slate-700">
                          {share.name}
                          <span className="ml-2 text-xs text-slate-500">
                            ({share.email || "former member"})
                          </span>
                        </span>
                        <span className="font-medium text-slate-900">
                          {formatMoney(share.shareAmount, currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            Member-wise summary
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Amount paid is separate from the participant share owed.
          </p>
        </div>
        {loading ? (
          <p role="status" className="mt-5 text-sm text-slate-600">
            Loading member summaries...
          </p>
        ) : members.length === 0 ? (
          <p className="mt-5 text-sm text-slate-600">
            No active trip members were found.
          </p>
        ) : (
          <ul className="mt-5 grid gap-4 lg:grid-cols-2">
            {members.map((member) => (
              <li
                key={member.userId}
                className="rounded-xl border border-slate-200 p-4"
              >
                <h3 className="font-semibold text-slate-900">{member.name}</h3>
                <p className="text-sm text-slate-500">{member.email}</p>
                <span
                  className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${
                    member.isActiveMember
                      ? "bg-emerald-50 text-emerald-800"
                      : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {member.membershipStatus}
                </span>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-slate-500">Personally paid</dt>
                    <dd className="mt-1 font-semibold text-slate-900">
                      {formatMoney(member.totalPaid, currency)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Expense share</dt>
                    <dd className="mt-1 font-semibold text-slate-900">
                      {formatMoney(member.totalShare, currency)}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-slate-500">
                      Net position (paid minus share)
                    </dt>
                    <dd className="mt-1 font-semibold text-slate-900">
                      {formatMoney(member.netPosition, currency)}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-slate-500">
                      Adjusted net position after completed payments
                    </dt>
                    <dd className="mt-1 font-semibold text-slate-900">
                      {formatMoney(member.adjustedNetPosition, currency)}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-slate-500">Expenses participated in</dt>
                    <dd className="mt-1 font-medium text-slate-800">
                      {member.participatedExpenseCount}
                    </dd>
                  </div>
                </dl>
                <details className="mt-4 border-t border-slate-100 pt-3">
                  <summary className="cursor-pointer text-sm font-semibold text-indigo-700">
                    Category shares and expense history
                  </summary>
                  <ul className="mt-3 space-y-1 text-sm text-slate-700">
                    {CATEGORIES.map((item) => (
                      <li key={item.value} className="flex justify-between">
                        <span>{item.label}</span>
                        <span>
                          {formatMoney(
                            member.categoryShares[item.value],
                            currency,
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {member.history.length === 0 ? (
                    <p className="mt-3 text-sm text-slate-500">
                      No expense shares recorded.
                    </p>
                  ) : (
                    <ul className="mt-3 divide-y divide-slate-100">
                      {member.history.map((item) => (
                        <li
                          key={item.expenseId}
                          className="flex justify-between gap-3 py-2 text-sm"
                        >
                          <span className="min-w-0">
                            <span className="block truncate">{item.title}</span>
                            <span className="text-xs capitalize text-slate-500">
                              {item.category} · {formatDate(item.date)}
                            </span>
                          </span>
                          <span className="shrink-0 font-medium">
                            {formatMoney(item.shareAmount, currency)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}

function ExpenseForm({
  tripId,
  currency,
  members,
  initialExpense,
  onCancel,
  onSaved,
  setError,
}: {
  tripId: string;
  currency: string;
  members: ExpenseMember[];
  initialExpense: Expense | null;
  onCancel: () => void;
  onSaved: (message: string) => void;
  setError: (message: string) => void;
}) {
  const activeMemberIds = new Set(members.map((member) => member.userId));
  const initialShares =
    initialExpense?.shares.filter((share) => activeMemberIds.has(share.userId)) ??
    [];
  const [title, setTitle] = useState(initialExpense?.title ?? "");
  const [description, setDescription] = useState(
    initialExpense?.description ?? "",
  );
  const [amount, setAmount] = useState(
    initialExpense ? toMoneyInput(initialExpense.amount) : "",
  );
  const [category, setCategory] = useState<Category>(
    initialExpense?.category ?? "food",
  );
  const [date, setDate] = useState(
    initialExpense?.date.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
  );
  const [paidBy, setPaidBy] = useState(
    initialExpense && activeMemberIds.has(initialExpense.paidBy.userId)
      ? initialExpense.paidBy.userId
      : members[0]?.userId ?? "",
  );
  const [participantIds, setParticipantIds] = useState(
    initialShares.map((share) => share.userId),
  );
  const [splitType, setSplitType] = useState<SplitType>(
    initialExpense?.splitType ?? "equal",
  );
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>(
    Object.fromEntries(
      initialShares.map((share) => [
        share.userId,
        toMoneyInput(share.shareAmount),
      ]) ?? [],
    ),
  );
  const [saving, setSaving] = useState(false);

  const amountPaise = parseAmountToPaise(amount);
  const selectedMemberNames = new Map(
    members.map((member) => [member.userId, member.name]),
  );
  const equalShares =
    amountPaise !== null && participantIds.length > 0
      ? calculateEqualShares(amountPaise, participantIds)
      : [];
  const customShares =
    amountPaise !== null
      ? calculateCustomShares(amountPaise, participantIds, customAmounts)
      : null;
  const previewShares = splitType === "equal" ? equalShares : customShares ?? [];
  const enteredCustomTotal = participantIds.reduce(
    (sum, userId) =>
      sum + (parseShareAmountToPaise(customAmounts[userId]) ?? 0),
    0,
  );
  const remainingPaise =
    splitType === "custom" && amountPaise !== null
      ? amountPaise - enteredCustomTotal
      : null;
  const invalidCustomAmount = participantIds.some(
    (userId) => parseShareAmountToPaise(customAmounts[userId]) === null,
  );
  const splitIsValid =
    amountPaise !== null &&
    participantIds.length > 0 &&
    (splitType === "equal" || customShares !== null);

  function toggleParticipant(userId: string) {
    const removing = participantIds.includes(userId);
    setParticipantIds((current) => {
      if (removing) {
        return current.filter((id) => id !== userId);
      }
      return [...current, userId];
    });
    setCustomAmounts((current) => {
      const next = { ...current };
      if (removing) {
        delete next[userId];
      } else {
        next[userId] = next[userId] ?? "";
      }
      return next;
    });
  }

  async function submitExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!splitIsValid) {
      setError(
        splitType === "custom"
          ? "Custom participant shares must add up exactly to the total."
          : "Enter an amount and select at least one participant.",
      );
      return;
    }

    setSaving(true);
    setError("");
    const body = {
      title,
      description,
      amount,
      category,
      date,
      paidBy,
      participantIds,
      splitType,
      ...(splitType === "custom" ? { customShares: customAmounts } : {}),
    };
    try {
      const response = await fetch(
        initialExpense
          ? `/api/trips/${tripId}/expenses/${initialExpense.id}`
          : `/api/trips/${tripId}/expenses`,
        {
          method: initialExpense ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "We could not save this expense.");
        return;
      }
      onSaved(initialExpense ? "Expense updated." : "Expense added.");
    } catch {
      setError("We could not save this expense right now.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={submitExpense}
      className="mt-6 space-y-5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 sm:p-6"
    >
      <div>
        <h3 className="text-lg font-semibold text-slate-900">
          {initialExpense ? "Edit expense" : "Add expense"}
        </h3>
        <p className="mt-1 text-sm text-slate-600">
          The payer is independent from the people sharing this expense.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-slate-700">
          Expense title
          <input
            required
            maxLength={120}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-slate-300 bg-white px-3"
            placeholder="e.g. Dinner"
          />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Total amount ({currency})
          <input
            required
            type="number"
            min="0.01"
            step="0.01"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-slate-300 bg-white px-3"
            placeholder="0.00"
          />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Category
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value as Category)}
            className="mt-1 h-11 w-full rounded-lg border border-slate-300 bg-white px-3"
          >
            {CATEGORIES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Date of expense
          <input
            required
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-slate-300 bg-white px-3"
          />
        </label>
        <label className="text-sm font-medium text-slate-700 sm:col-span-2">
          Paid by
          <select
            required
            value={paidBy}
            onChange={(event) => setPaidBy(event.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-slate-300 bg-white px-3"
          >
            <option value="" disabled>
              Select payer
            </option>
            {members.map((member) => (
              <option key={member.userId} value={member.userId}>
                {member.name} ({member.email})
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700 sm:col-span-2">
          Description (optional)
          <textarea
            rows={2}
            maxLength={1000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
          />
        </label>
      </div>

      <fieldset>
        <legend className="text-sm font-semibold text-slate-800">
          Participants ({participantIds.length} of {members.length} members
          selected)
        </legend>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setParticipantIds(members.map((member) => member.userId));
              setCustomAmounts((current) =>
                Object.fromEntries(
                  members.map((member) => [
                    member.userId,
                    current[member.userId] ?? "",
                  ]),
                ),
              );
            }}
            className="rounded-md border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700"
          >
            Select all
          </button>
          <button
            type="button"
            onClick={() => {
              setParticipantIds([]);
              setCustomAmounts({});
            }}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            Clear all
          </button>
        </div>
        {members.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">
            Active trip members are required before creating an expense.
          </p>
        ) : (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {members.map((member) => (
              <label
                key={member.userId}
                className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm"
              >
                <input
                  type="checkbox"
                  checked={participantIds.includes(member.userId)}
                  onChange={() => toggleParticipant(member.userId)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                <span className="min-w-0 truncate text-slate-800">
                  {member.name}
                  <span className="ml-2 text-xs text-slate-500">
                    {member.email}
                  </span>
                </span>
              </label>
            ))}
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend className="text-sm font-semibold text-slate-800">
          Split method
        </legend>
        <div className="mt-2 flex flex-wrap gap-4">
          {(["equal", "custom"] as const).map((method) => (
            <label key={method} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`split-${tripId}`}
                value={method}
                checked={splitType === method}
                onChange={() => setSplitType(method)}
              />
              <span className="capitalize">{method} split</span>
            </label>
          ))}
        </div>
      </fieldset>

      {splitType === "custom" && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Enter each selected participant&apos;s share. Shares must exactly
            equal the total.
          </p>
          {participantIds.map((userId) => (
            <label
              key={userId}
              className="flex items-center justify-between gap-3 text-sm"
            >
              <span>{selectedMemberNames.get(userId) ?? "Member"}</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={customAmounts[userId] ?? ""}
                onChange={(event) =>
                  setCustomAmounts((current) => ({
                    ...current,
                    [userId]: event.target.value,
                  }))
                }
                className="h-10 w-36 rounded-lg border border-slate-300 bg-white px-3 text-right"
                aria-label={`Custom share for ${selectedMemberNames.get(userId) ?? "member"}`}
              />
            </label>
          ))}
          <p
            className={`text-sm font-semibold ${
              remainingPaise === 0 ? "text-emerald-700" : "text-amber-800"
            }`}
            aria-live="polite"
          >
            Remaining:{" "}
            {remainingPaise === null
              ? "--"
              : formatMoney(remainingPaise, currency)}
          </p>
          {invalidCustomAmount && (
            <p className="text-sm text-red-700">
              Enter a non-negative amount for every selected participant.
            </p>
          )}
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <h4 className="font-semibold text-slate-900">Final allocation</h4>
        {previewShares.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            Enter a valid total and select participants to preview shares.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100">
            {previewShares.map((share) => (
              <li
                key={share.userId}
                className="flex justify-between gap-3 py-2 text-sm"
              >
                <span>{selectedMemberNames.get(share.userId) ?? "Member"}</span>
                <span className="font-medium">
                  {formatMoney(share.shareAmount, currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 border-t border-slate-100 pt-3 text-sm font-semibold text-slate-900">
          Total allocated:{" "}
          {formatMoney(
            previewShares.reduce((sum, share) => sum + share.shareAmount, 0),
            currency,
          )}{" "}
          / {amountPaise === null ? "--" : formatMoney(amountPaise, currency)}
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={saving || !splitIsValid || members.length === 0}
          className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving
            ? "Saving..."
            : initialExpense
              ? "Save changes"
              : "Save expense"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
