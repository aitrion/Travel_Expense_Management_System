"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import CurrencyPicker from "@/components/trips/CurrencyPicker";
import { getLocalDateString, parseTripValues } from "@/lib/trip-validation";
import type { TripSummary, TripValues } from "@/types/trip";

type TripFormProps = {
  mode: "create" | "edit";
  tripId?: string;
  initialValues?: TripValues;
  onSaved?: (trip: TripSummary) => void;
  onCancel?: () => void;
};

type TripResponse = {
  trip?: TripSummary;
  error?: string;
  field?: "startDate" | "endDate";
};

const EMPTY_VALUES: TripValues = {
  name: "",
  destination: "",
  description: "",
  startDate: "",
  endDate: "",
  currency: "INR",
};

const INPUT_CLASS =
  "mt-2 h-11 w-full rounded-lg border border-slate-300 px-3 text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100 disabled:bg-slate-50";
type DateField = "startDate" | "endDate";

export default function TripForm({
  mode,
  tripId,
  initialValues,
  onSaved,
  onCancel,
}: TripFormProps) {
  const router = useRouter();
  const [values, setValues] = useState<TripValues>(
    initialValues ?? EMPTY_VALUES,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<DateField, string>>
  >({});
  const today = getLocalDateString() ?? "";

  function updateValue<Key extends keyof TripValues>(
    key: Key,
    value: TripValues[Key],
  ) {
    setValues((current) => ({ ...current, [key]: value }));
    if (key === "startDate" || key === "endDate") {
      setFieldErrors({});
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setFieldErrors({});

    const parsed = parseTripValues(values, {
      mode,
      previous: mode === "edit" ? initialValues : undefined,
    });
    if ("error" in parsed) {
      if (parsed.field) {
        setFieldErrors({ [parsed.field]: parsed.error });
      } else {
        setError(parsed.error);
      }
      return;
    }

    setSaving(true);
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const response = await fetch(
        mode === "create" ? "/api/trips" : `/api/trips/${tripId}`,
        {
          method: mode === "create" ? "POST" : "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(timeZone ? { "x-time-zone": timeZone } : {}),
          },
          body: JSON.stringify(parsed.values),
        },
      );
      const result = (await response.json()) as TripResponse;
      if (!response.ok || !result.trip) {
        if (result.field) {
          setFieldErrors({ [result.field]: result.error ?? "Invalid date." });
        } else {
          setError(result.error ?? "We could not save this trip.");
        }
        return;
      }

      if (mode === "edit") {
        onSaved?.(result.trip);
      } else {
        router.push(`/trips/${result.trip.id}`);
        router.refresh();
      }
    } catch {
      setError("We could not save this trip right now. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block text-sm font-medium text-slate-700">
          Trip name
          <input
            type="text"
            autoComplete="off"
            maxLength={120}
            required
            value={values.name}
            onChange={(event) => updateValue("name", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Destination
          <input
            type="text"
            autoComplete="off"
            maxLength={120}
            required
            value={values.destination}
            onChange={(event) =>
              updateValue("destination", event.target.value)
            }
            className={INPUT_CLASS}
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Start date
          {fieldErrors.startDate && (
            <span
              id="trip-start-date-error"
              className="mt-1 block text-xs font-normal text-red-700"
            >
              {fieldErrors.startDate}
            </span>
          )}
          <input
            type="date"
            required
            min={mode === "create" ? today : undefined}
            value={values.startDate}
            onChange={(event) => updateValue("startDate", event.target.value)}
            aria-invalid={Boolean(fieldErrors.startDate)}
            aria-describedby={
              fieldErrors.startDate ? "trip-start-date-error" : undefined
            }
            id="trip-start-date"
            className={INPUT_CLASS}
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          End date
          {fieldErrors.endDate && (
            <span
              id="trip-end-date-error"
              className="mt-1 block text-xs font-normal text-red-700"
            >
              {fieldErrors.endDate}
            </span>
          )}
          <input
            type="date"
            required
            min={
              mode === "create"
                ? values.startDate || today
                : values.startDate || undefined
            }
            value={values.endDate}
            onChange={(event) => updateValue("endDate", event.target.value)}
            aria-invalid={Boolean(fieldErrors.endDate)}
            aria-describedby={
              fieldErrors.endDate ? "trip-end-date-error" : undefined
            }
            id="trip-end-date"
            className={INPUT_CLASS}
          />
        </label>
        <CurrencyPicker
          value={values.currency}
          onChange={(currency) => updateValue("currency", currency)}
        />
        <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
          Description <span className="font-normal text-slate-400">(optional)</span>
          <textarea
            rows={4}
            maxLength={2000}
            value={values.description}
            onChange={(event) =>
              updateValue("description", event.target.value)
            }
            className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
          />
        </label>
      </div>
      <div className="flex flex-wrap justify-end gap-3 border-t border-slate-100 pt-4">
        {mode === "edit" && (
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {saving
            ? "Saving..."
            : mode === "create"
              ? "Create trip"
              : "Save changes"}
        </button>
      </div>
    </form>
  );
}
