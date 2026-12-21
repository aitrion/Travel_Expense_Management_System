import "server-only";

import mongoose from "mongoose";

export interface ExpenseSplit {
  expense: mongoose.Types.ObjectId;
  trip: mongoose.Types.ObjectId;
  user: mongoose.Types.ObjectId;
  shareAmount: number;
  percentage?: number;
  isPaid: boolean;
  paidAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ExpenseSplitSchema = new mongoose.Schema<ExpenseSplit>(
  {
    expense: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Expense",
      required: [true, "Expense is required."],
    },
    trip: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Trip",
      required: [true, "Trip is required."],
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "User is required."],
    },
    shareAmount: {
      type: Number,
      required: [true, "Share amount is required."],
      min: [0, "Share amount cannot be negative."],
      validate: {
        validator: Number.isInteger,
        message: "Share amount must be an integer number of paise.",
      },
    },
    percentage: {
      type: Number,
      validate: {
        validator: (value: number) => value > 0 && value <= 100,
        message: "Percentage must be greater than 0 and at most 100.",
      },
    },
    isPaid: {
      type: Boolean,
      default: false,
    },
    paidAt: {
      type: Date,
    },
  },
  { timestamps: true },
);

ExpenseSplitSchema.pre(
  "validate",
  { document: true, query: false },
  function () {
    if (this.paidAt && !this.isPaid) {
      this.invalidate("paidAt", "paidAt can only be set for a paid share.");
    }
  },
);

ExpenseSplitSchema.index({ expense: 1, user: 1 }, { unique: true });
ExpenseSplitSchema.index({ trip: 1 });
ExpenseSplitSchema.index({ trip: 1, user: 1, expense: 1 });
ExpenseSplitSchema.index({ user: 1 });

const ExpenseSplitModel =
  mongoose.models.ExpenseSplit ||
  mongoose.model<ExpenseSplit>("ExpenseSplit", ExpenseSplitSchema);

export default ExpenseSplitModel;
