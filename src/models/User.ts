import "server-only";

import mongoose from "mongoose";
import { UPI_ID_PATTERN } from "@/types/profile";
import type { PaymentVisibility } from "@/types/profile";

export interface User {
  name: string;
  email: string;
  passwordHash: string;
  avatar?: string;
  avatarStorageId?: string;
  isEmailVerified: boolean;
  sessionVersion: number;
  mobileNumber?: string;
  isPhoneVerified: boolean;
  upiId?: string;
  paymentVisibility: PaymentVisibility;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new mongoose.Schema<User>(
  {
    name: {
      type: String,
      required: [true, "Name is required."],
      trim: true,
    },
    email: {
      type: String,
      required: [true, "Email is required."],
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Please provide a valid email."],
    },
    passwordHash: {
      type: String,
      required: [true, "Password hash is required."],
    },
    avatar: {
      type: String,
    },
    avatarStorageId: {
      type: String,
      select: false,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    sessionVersion: {
      type: Number,
      default: 0,
      min: 0,
    },
    mobileNumber: {
      type: String,
      trim: true,
    },
    isPhoneVerified: {
      type: Boolean,
      default: false,
    },
    upiId: {
      type: String,
      trim: true,
      match: [
        UPI_ID_PATTERN,
        "Please provide a valid UPI ID.",
      ],
    },
    paymentVisibility: {
      type: String,
      enum: ["private", "trip_members", "receiving_only"],
      default: "receiving_only",
    },
  },
  { timestamps: true },
);

UserSchema.index({ email: 1 }, { unique: true });

const UserModel =
  mongoose.models.User || mongoose.model<User>("User", UserSchema);

export default UserModel;
