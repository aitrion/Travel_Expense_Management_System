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

const InvitationModel =
  mongoose.models.Invitation ||
  mongoose.model<Invitation>("Invitation", InvitationSchema);

export default InvitationModel;
