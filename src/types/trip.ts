export type TripStatus = "upcoming" | "ongoing" | "completed" | "cancelled";
export type TripRole = "admin" | "member";
export type TripPaymentVisibility =
  | "private"
  | "trip_members"
  | "receiving_only";

export interface TripValues {
  name: string;
  destination: string;
  description: string;
  startDate: string;
  endDate: string;
  currency: string;
}

export interface TripSummary extends TripValues {
  id: string;
  status: TripStatus;
  role: TripRole;
  isCreator: boolean;
  archived: boolean;
}

export interface TripDetails extends TripSummary {
  canAddExpenses: boolean;
  creator: {
    name: string;
  };
}
