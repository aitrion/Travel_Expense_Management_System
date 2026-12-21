import type { TripStatus, TripValues } from "@/types/trip";
import { isSupportedCurrency } from "@/lib/currencies";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const TRIP_FIELDS = new Set([
  "name",
  "destination",
  "description",
  "startDate",
  "endDate",
  "currency",
]);

type TripDateField = "startDate" | "endDate";
type TripValidationOptions = {
  mode: "create" | "edit";
  previous?: Pick<TripValues, "startDate" | "endDate">;
  today?: string;
  timeZone?: string;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseTripValues(
  value: unknown,
  options: TripValidationOptions,
):
  | { values: TripValues }
  | { error: string; field?: TripDateField } {
  if (!isRecord(value) || Object.keys(value).some((key) => !TRIP_FIELDS.has(key))) {
    return { error: "Submit valid trip details." };
  }

  const name = typeof value.name === "string" ? value.name.trim() : "";
  const destination =
    typeof value.destination === "string" ? value.destination.trim() : "";
  const description =
    value.description === undefined || value.description === null
      ? ""
      : typeof value.description === "string"
        ? value.description.trim()
        : null;
  const currency =
    value.currency === undefined
      ? "INR"
      : typeof value.currency === "string"
        ? value.currency.trim().toUpperCase()
        : "";

  if (
    !name ||
    name.length > 120 ||
    CONTROL_CHARACTERS.test(name) ||
    !destination ||
    destination.length > 120 ||
    CONTROL_CHARACTERS.test(destination) ||
    description === null ||
    description.length > 2000 ||
    CONTROL_CHARACTERS.test(description) ||
    !isSupportedCurrency(currency)
  ) {
    return { error: "Enter valid trip name, destination, description, and currency." };
  }

  const startDate = parseDate(value.startDate);
  const endDate = parseDate(value.endDate);
  if (!startDate || !endDate) {
    return {
      error: "Enter a valid date.",
      field: startDate ? "endDate" : "startDate",
    };
  }

  if (endDate < startDate) {
    return {
      error: "End date cannot be earlier than the start date.",
      field: "endDate",
    };
  }

  const normalizedStartDate = startDate;
  const normalizedEndDate = endDate;
  const today = options.today ?? getLocalDateString(new Date(), options.timeZone);
  if (!today) {
    return { error: "We could not determine your local date. Check your timezone settings." };
  }
  if (
    options.mode === "create" &&
    normalizedStartDate < today
  ) {
    return {
      error: "Start date cannot be in the past.",
      field: "startDate",
    };
  }
  if (
    options.mode === "edit" &&
    options.previous &&
    normalizedStartDate < today &&
    normalizedStartDate !== options.previous.startDate
  ) {
    return {
      error: "A changed start date cannot be in the past.",
      field: "startDate",
    };
  }
  if (
    options.mode === "edit" &&
    options.previous &&
    normalizedEndDate < today &&
    normalizedEndDate !== options.previous.endDate
  ) {
    return {
      error: "A changed end date cannot be in the past.",
      field: "endDate",
    };
  }

  return {
    values: {
      name,
      destination,
      description,
      startDate: normalizedStartDate,
      endDate: normalizedEndDate,
      currency,
    },
  };
}

export function getLocalDateString(
  now = new Date(),
  timeZone?: string,
): string | null {
  if (!timeZone) {
    return [
      now.getFullYear().toString().padStart(4, "0"),
      (now.getMonth() + 1).toString().padStart(2, "0"),
      now.getDate().toString().padStart(2, "0"),
    ].join("-");
  }

  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((item) => item.type === type)?.value;
    const year = part("year");
    const month = part("month");
    const day = part("day");
    return year && month && day ? `${year}-${month}-${day}` : null;
  } catch {
    return null;
  }
}

function parseDate(value: unknown): string | null {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) {
    return null;
  }

  const [year, month, day] = value.split("-").map(Number);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31,
    leapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth[month - 1]
    ? value
    : null;
}

export function getTripStatus(
  startDate: string,
  endDate: string,
  now = new Date(),
  persistedStatus?: TripStatus,
  timeZone?: string,
): TripStatus {
  if (persistedStatus === "cancelled") {
    return "cancelled";
  }
  if (persistedStatus === "completed") {
    return "completed";
  }

  const today = getLocalDateString(now, timeZone) ?? getLocalDateString(now);
  if (!today) {
    throw new Error("The current local date could not be determined.");
  }

  if (today < startDate) {
    return "upcoming";
  }
  if (today > endDate) {
    return "completed";
  }
  return "ongoing";
}

export function toDateInput(value: Date | string): string {
  return new Date(value).toISOString().slice(0, 10);
}
