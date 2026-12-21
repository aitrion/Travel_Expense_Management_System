import "server-only";

import mongoose from "mongoose";

export type ExpenseCategory =
  | "food"
  | "transport"
  | "hotel"
  | "shopping"
  | "other";
export type ExpenseSplitType = "equal" | "custom" | "percentage";

export interface Expense {
  trip: mongoose.Types.ObjectId;
  paidBy: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  title: string;
  description?: string;
  amount: number;
  category: ExpenseCategory;
  date: Date;
  notes?: string;
  receiptUrl?: string;
  splitType: ExpenseSplitType;
  createdAt: Date;
  updatedAt: Date;
}

const ExpenseSchema = new mongoose.Schema<Expense>(
  {
    trip: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Trip",
      required: [true, "Trip is required."],
    },
    paidBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Payer is required."],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Expense creator is required."],
    },
    title: {
      type: String,
      required: [true, "Expense title is required."],
      trim: true,
      minlength: [1, "Expense title cannot be empty."],
      maxlength: [120, "Expense title cannot exceed 120 characters."],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [1000, "Description cannot exceed 1000 characters."],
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
    category: {
      type: String,
      enum: ["food", "transport", "hotel", "shopping", "other"],
      required: [true, "Category is required."],
    },
    date: {
      type: Date,
      required: [true, "Expense date is required."],
      validate: {
        validator: (value: Date) => !Number.isNaN(value.getTime()),
        message: "Expense date must be valid.",
      },
    },
    notes: {
      type: String,
    },
    receiptUrl: {
      type: String,
    },
    splitType: {
      type: String,
      enum: ["equal", "custom", "percentage"],
      default: "equal",
    },
  },
  { timestamps: true },
);

ExpenseSchema.index({ trip: 1, date: -1 });
ExpenseSchema.index({ trip: 1, category: 1, date: -1 });
ExpenseSchema.index({ paidBy: 1 });
ExpenseSchema.index({ date: -1 });

const ExpenseModel =
  mongoose.models.Expense || mongoose.model<Expense>("Expense", ExpenseSchema);

export default ExpenseModel;
