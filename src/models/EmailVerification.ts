import "server-only";

import mongoose from "mongoose";

export interface EmailVerification {
  user: mongoose.Types.ObjectId;
  otpHash: string;
  expiresAt: Date;
  attempts: number;
  lastSentAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const EmailVerificationSchema = new mongoose.Schema<EmailVerification>(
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
    expiresAt: {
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
  },
  { timestamps: true },
);

EmailVerificationSchema.index({ user: 1 }, { unique: true });
EmailVerificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const EmailVerificationModel =
  mongoose.models.EmailVerification ||
  mongoose.model<EmailVerification>("EmailVerification", EmailVerificationSchema);

export default EmailVerificationModel;
