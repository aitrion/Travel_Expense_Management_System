import "server-only";

import mongoose from "mongoose";
import { isSupportedCurrency } from "@/lib/currencies";

export type TripStatus = "upcoming" | "ongoing" | "completed" | "cancelled";

export interface Trip {
  name: string;
  description?: string;
  location?: string;
  startDate: Date;
  endDate: Date;
  currency: string;
  createdBy: mongoose.Types.ObjectId;
  status: TripStatus;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const TripSchema = new mongoose.Schema<Trip>(
  {
    name: {
      type: String,
      required: [true, "Trip name is required."],
      trim: true,
    },
    description: {
      type: String,
    },
    location: {
      type: String,
      trim: true,
      required: [true, "Destination is required."],
    },
    startDate: {
      type: Date,
      required: [true, "Start date is required."],
    },
    endDate: {
      type: Date,
      required: [true, "End date is required."],
    },
    currency: {
      type: String,
      required: true,
      default: "INR",
      validate: {
        validator: isSupportedCurrency,
        message: "Currency must be a supported ISO currency code.",
      },
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Trip creator is required."],
    },
    status: {
      type: String,
      enum: ["upcoming", "ongoing", "completed", "cancelled"],
      default: "upcoming",
    },
    archivedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

TripSchema.pre(
  "validate",
  { document: true, query: false },
  function () {
    if (this.endDate < this.startDate) {
      this.invalidate(
        "endDate",
        "End date must be on or after the start date.",
      );
    }
  },
);

TripSchema.index({ createdBy: 1 });
TripSchema.index({ status: 1 });

const TripModel =
  mongoose.models.Trip || mongoose.model<Trip>("Trip", TripSchema);

export default TripModel;
