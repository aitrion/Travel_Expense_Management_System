"use client";

import { useEffect, useState } from "react";
import type { TripPaymentVisibility } from "@/types/trip";

type PrivacyResponse = {
  visibility?: TripPaymentVisibility;
  error?: string;
};

const OPTIONS: {
  value: TripPaymentVisibility;
  label: string;
  description: string;
}[] = [
  {
    value: "private",
    label: "Private",
    description:
      "Trip members cannot view your payment details through this trip.",
  },
  {
    value: "trip_members",
    label: "Trip Members",
    description:
      "Any active member of this trip can view your payment details.",
  },
  {
    value: "receiving_only",
    label: "Receiving Only",
    description:
      "Members can view your payment details only for a pending settlement payable to you.",
  },
];

export default function TripPaymentPrivacy({
  tripId,
}: {
  tripId: string;
}) {
  const [visibility, setVisibility] =
    useState<TripPaymentVisibility | null>(null);
  const [draft, setDraft] = useState<TripPaymentVisibility | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let active = true;

    async function loadSetting() {
      try {
        const response = await fetch(
          `/api/trips/${tripId}/payment-privacy`,
          { cache: "no-store" },
        );
        const result = (await response.json()) as PrivacyResponse;
        if (!response.ok || !result.visibility) {
          throw new Error(
            result.error ?? "We could not load your privacy setting.",
          );
        }
        if (active) {
          setVisibility(result.visibility);
          setDraft(result.visibility);
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "We could not load your privacy setting.",
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadSetting();
    return () => {
      active = false;
    };
  }, [tripId]);

  async function saveSetting() {
    if (!draft || draft === visibility) {
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch(
        `/api/trips/${tripId}/payment-privacy`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ visibility: draft }),
        },
      );
      const result = (await response.json()) as PrivacyResponse;
      if (!response.ok || !result.visibility) {
        setError(
          result.error ?? "We could not save your privacy setting.",
        );
        return;
      }

      setVisibility(result.visibility);
      setDraft(result.visibility);
      setSuccess("Your trip payment privacy setting has been saved.");
    } catch {
      setError("We could not save your privacy setting right now.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">
          Payment privacy for this trip
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Choose who can view your payment details in this trip. This setting
          applies only to your membership here and does not affect other trips.
        </p>
        {!loading && visibility && (
          <p className="mt-2 text-sm font-medium text-slate-700">
            Current trip setting:{" "}
            {OPTIONS.find((option) => option.value === visibility)?.label}
          </p>
        )}
      </div>

      {loading ? (
        <p role="status" className="mt-5 text-sm text-slate-600">
          Loading your privacy setting...
        </p>
      ) : (
        <>
          {error && (
            <p
              role="alert"
              className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {error}
            </p>
          )}
          {success && (
            <p
              role="status"
              className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
            >
              {success}
            </p>
          )}
          <fieldset
            disabled={saving || !draft}
            className="mt-5 space-y-3"
          >
            <legend className="sr-only">
              Payment privacy in this trip
            </legend>
            {OPTIONS.map((option) => (
              <label
                key={option.value}
                className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm text-slate-700 hover:bg-slate-50"
              >
                <input
                  type="radio"
                  name={`trip-payment-visibility-${tripId}`}
                  value={option.value}
                  checked={draft === option.value}
                  onChange={() => {
                    setDraft(option.value);
                    setSuccess("");
                  }}
                  className="mt-1 accent-indigo-600"
                />
                <span>
                  <span className="block font-semibold text-slate-900">
                    {option.label}
                  </span>
                  <span className="mt-1 block text-xs text-slate-500">
                    {option.description}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <button
            type="button"
            onClick={() => void saveSetting()}
            disabled={saving || !draft || draft === visibility}
            className="mt-5 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save privacy setting"}
          </button>
        </>
      )}
    </section>
  );
}
