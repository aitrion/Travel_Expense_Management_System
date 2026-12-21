import "server-only";

import type mongoose from "mongoose";
import type { TripPaymentVisibility } from "@/types/trip";
import TripMemberModel from "@/models/TripMember";
import UserModel from "@/models/User";

export function isTripPaymentVisibility(
  value: unknown,
): value is TripPaymentVisibility {
  return (
    value === "private" ||
    value === "trip_members" ||
    value === "receiving_only"
  );
}

export async function getTripMemberPaymentVisibility(membership: {
  _id: mongoose.Types.ObjectId;
  user: mongoose.Types.ObjectId;
  paymentVisibility?: TripPaymentVisibility | null;
}): Promise<TripPaymentVisibility | null> {
  if (isTripPaymentVisibility(membership.paymentVisibility)) {
    return membership.paymentVisibility;
  }

  const user = await UserModel.findById(membership.user)
    .select("paymentVisibility")
    .lean()
    .exec();
  const fallback: TripPaymentVisibility =
    user?.paymentVisibility === "private" ||
    user?.paymentVisibility === "trip_members"
      ? user.paymentVisibility
      : "receiving_only";

  const initialized = await TripMemberModel.findOneAndUpdate(
    {
      _id: membership._id,
      user: membership.user,
      status: "active",
      $or: [
        { paymentVisibility: { $exists: false } },
        { paymentVisibility: null },
      ],
    },
    { $set: { paymentVisibility: fallback } },
    { new: true },
  )
    .select("paymentVisibility")
    .lean()
    .exec();
  if (isTripPaymentVisibility(initialized?.paymentVisibility)) {
    return initialized.paymentVisibility;
  }

  const latest = await TripMemberModel.findOne({
    _id: membership._id,
    user: membership.user,
    status: "active",
  })
    .select("paymentVisibility")
    .lean()
    .exec();
  return isTripPaymentVisibility(latest?.paymentVisibility)
    ? latest.paymentVisibility
    : null;
}
