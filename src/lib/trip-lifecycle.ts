export type TripLifecycleStatus =
  | "upcoming"
  | "ongoing"
  | "completed"
  | "cancelled";

export function getUtcStartOfToday(now = new Date()): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

export function isTripCompleted(
  status: TripLifecycleStatus,
  endDate: Date,
  now = new Date(),
): boolean {
  return status === "completed" || endDate < getUtcStartOfToday(now);
}

export function canCompleteTrip(
  status: TripLifecycleStatus,
  archivedAt: Date | null | undefined,
  endDate: Date,
  now = new Date(),
): boolean {
  return (
    !archivedAt &&
    status !== "cancelled" &&
    !isTripCompleted(status, endDate, now)
  );
}

export function canModifyTrip(
  status: TripLifecycleStatus,
  archivedAt: Date | null | undefined,
  endDate: Date,
  now = new Date(),
): boolean {
  return (
    !archivedAt &&
    status !== "cancelled" &&
    !isTripCompleted(status, endDate, now)
  );
}

export function canModifyTripSettlement(
  status: TripLifecycleStatus,
  archivedAt: Date | null | undefined,
): boolean {
  return status !== "cancelled" && !archivedAt;
}

export function canPermanentlyDeleteTrip(
  archivedAt: Date | null | undefined,
): boolean {
  return archivedAt != null;
}
