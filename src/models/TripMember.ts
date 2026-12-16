import "server-only";

import mongoose from "mongoose";

export type TripMemberRole = "admin" | "member";
export type TripMemberStatus = "active" | "removed";

export interface TripMember {
  trip: mongoose.Types.ObjectId;
  user: mongoose.Types.ObjectId;
  role: TripMemberRole;
  canAddExpenses: boolean;
  joinedAt: Date;
  status: TripMemberStatus;
  createdAt: Date;
  updatedAt: Date;
}

const TripMemberSchema = new mongoose.Schema<TripMember>(
  {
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
    role: {
      type: String,
      enum: ["admin", "member"],
      default: "member",
    },
    canAddExpenses: {
      type: Boolean,
      default: true,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
    status: {
      type: String,
      enum: ["active", "removed"],
      default: "active",
    },
  },
  { timestamps: true },
);

TripMemberSchema.index({ trip: 1, user: 1 }, { unique: true });
TripMemberSchema.index({ user: 1 });

const TripMemberModel =
  mongoose.models.TripMember ||
  mongoose.model<TripMember>("TripMember", TripMemberSchema);

export default TripMemberModel;
