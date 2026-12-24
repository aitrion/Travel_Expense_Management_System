import "server-only";

import mongoose from "mongoose";

export interface PasswordReset {
  user: mongoose.Types.ObjectId;
  otpHash: string;
  otpExpiresAt: Date;
  attempts: number;
  lastSentAt: Date;
  verifiedAt: Date | null;
  resetTokenHash: string | null;
  resetTokenExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const PasswordResetSchema = new mongoose.Schema<PasswordReset>(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    otpHash: {
      type: String,
      required: true,
    },
    otpExpiresAt: {
      type: Date,
      required: true,
    },
    attempts: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      max: 5,
    },
    lastSentAt: {
      type: Date,
      required: true,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    resetTokenHash: {
      type: String,
      default: null,
      select: false,
    },
    resetTokenExpiresAt: {
      type: Date,
      default: null,
      select: false,
    },
  },
  { timestamps: true },
);

PasswordResetSchema.index({ user: 1 }, { unique: true });
PasswordResetSchema.index({ otpExpiresAt: 1 }, { expireAfterSeconds: 0 });

const PasswordResetModel =
  mongoose.models.PasswordReset ||
  mongoose.model<PasswordReset>("PasswordReset", PasswordResetSchema);

export default PasswordResetModel;
