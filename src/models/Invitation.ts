import "server-only";

import mongoose from "mongoose";

export type InvitationStatus =
  | "pending"
  | "accepted"
  | "revoked"
  | "expired";

export interface Invitation {
  trip: mongoose.Types.ObjectId;
  invitedBy: mongoose.Types.ObjectId;
  email: string;
  message?: string;
  tokenHash: string;
  expiresAt: Date;
  status: InvitationStatus;
  acceptedBy?: mongoose.Types.ObjectId;
  acceptedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const InvitationSchema = new mongoose.Schema<Invitation>(
  {
    trip: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Trip",
      required: [true, "Trip is required."],
    },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Inviter is required."],
    },
    email: {
      type: String,
      required: [true, "Invitee email is required."],
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Please provide a valid email."],
    },
    message: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    tokenHash: {
      type: String,
      required: [true, "Invitation token hash is required."],
    },
    expiresAt: {
      type: Date,
      required: [true, "Expiration date is required."],
    },
    status: {
      type: String,
      enum: ["pending", "accepted", "revoked", "expired"],
      default: "pending",
    },
    acceptedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    acceptedAt: {
      type: Date,
    },
  },
  { timestamps: true },
);

InvitationSchema.pre(
  "validate",
  { document: true, query: false },
  function () {
    if (this.isNew && this.expiresAt <= new Date()) {
      this.invalidate(
        "expiresAt",
        "Invitation expiration date must be in the future.",
      );
    }
  },
);

InvitationSchema.index({ tokenHash: 1 }, { unique: true });
InvitationSchema.index({ trip: 1 });
InvitationSchema.index({ invitedBy: 1 });
InvitationSchema.index({ expiresAt: 1 });
InvitationSchema.index(
  { trip: 1, email: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: "pending",
      email: { $type: "string" },
    },
  },
);

const InvitationModel =
  mongoose.models.Invitation ||
  mongoose.model<Invitation>("Invitation", InvitationSchema);

export default InvitationModel;
