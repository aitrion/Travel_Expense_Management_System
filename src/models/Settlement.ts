import "server-only";

import mongoose from "mongoose";

export type SettlementStatus =
  | "pending"
  | "completed"
  | "cancelled"
  | "rejected";

export interface Settlement {
  trip: mongoose.Types.ObjectId;
  fromUser: mongoose.Types.ObjectId;
  toUser: mongoose.Types.ObjectId;
  amount: number;
  status: SettlementStatus;
  paymentMethod?: string;
  note?: string;
  settledAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const SettlementSchema = new mongoose.Schema<Settlement>(
  {
    trip: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Trip",
      required: [true, "Trip is required."],
    },
    fromUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Payer is required."],
    },
    toUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Recipient is required."],
    },
    amount: {
      type: Number,
      required: [true, "Amount is required."],
      min: [1, "Amount must be a positive number of paise."],
      validate: {
        validator: Number.isInteger,
        message: "Amount must be an integer number of paise.",
      },
    },
    status: {
      type: String,
      enum: ["pending", "completed", "cancelled", "rejected"],
      default: "pending",
    },
    paymentMethod: {
      type: String,
    },
    note: {
      type: String,
    },
    settledAt: {
      type: Date,
    },
  },
  { timestamps: true },
);

SettlementSchema.pre(
  "validate",
  { document: true, query: false },
  function () {
    if (this.fromUser && this.toUser && this.fromUser.equals(this.toUser)) {
      this.invalidate("toUser", "The sender and recipient must be different.");
    }

    if (this.status === "completed" && !this.settledAt) {
      this.settledAt = new Date();
    } else if (this.settledAt && this.status !== "completed") {
      this.invalidate(
        "settledAt",
        "settledAt can only be set for a completed settlement.",
      );
    }
  },
);

SettlementSchema.index({ trip: 1, status: 1 });
SettlementSchema.index({ fromUser: 1 });
SettlementSchema.index({ toUser: 1 });
SettlementSchema.index({ status: 1 });

const SettlementModel =
  mongoose.models.Settlement ||
  mongoose.model<Settlement>("Settlement", SettlementSchema);

export default SettlementModel;
