import mongoose from "mongoose";
import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import { createUpiPaymentUri, UPI_ID_PATTERN } from "@/lib/profile";
import { getTripMemberPaymentVisibility } from "@/lib/trip-payment-privacy";
import SettlementModel from "@/models/Settlement";
import TripMemberModel from "@/models/TripMember";
import TripModel from "@/models/Trip";
import UserModel from "@/models/User";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: PRIVATE_HEADERS,
  });
}

function isObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ tripId: string; userId: string }> },
) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const { tripId, userId } = await params;
  if (!isObjectId(tripId) || !isObjectId(userId)) {
    return jsonResponse({ error: "Payment information not found." }, 404);
  }

  const settlementId = new URL(request.url).searchParams.get("settlementId");
  if (settlementId && !isObjectId(settlementId)) {
    return jsonResponse({ error: "Payment information not found." }, 404);
  }

  try {
    await connectToDatabase();

    const [trip, requesterMembership, recipientMembership, recipient] =
      await Promise.all([
        TripModel.findOne({
          _id: tripId,
          status: { $ne: "cancelled" },
          $or: [{ archivedAt: null }, { archivedAt: { $exists: false } }],
        })
          .select("currency")
          .exec(),
        TripMemberModel.exists({
          trip: tripId,
          user: sessionUser.id,
          status: "active",
        }),
        TripMemberModel.findOne({
          trip: tripId,
          user: userId,
          status: "active",
        })
          .select("_id user paymentVisibility")
          .exec(),
        UserModel.findById(userId)
          .select("name upiId")
          .exec(),
      ]);

    if (!trip || !requesterMembership || !recipientMembership || !recipient) {
      return jsonResponse({ error: "Payment information not found." }, 404);
    }

    const paymentVisibility =
      await getTripMemberPaymentVisibility(recipientMembership);
    if (!paymentVisibility || paymentVisibility === "private") {
      return jsonResponse({ error: "Payment information not found." }, 404);
    }

    if (!recipient.upiId || !UPI_ID_PATTERN.test(recipient.upiId)) {
      return jsonResponse({ error: "Payment information not found." }, 404);
    }

    let settlement: { amount: number } | null = null;
    if (settlementId) {
      settlement = await SettlementModel.findOne({
        _id: new mongoose.Types.ObjectId(settlementId),
        trip: tripId,
        fromUser: sessionUser.id,
        toUser: userId,
        status: "pending",
      })
        .select("amount")
        .lean()
        .exec();
    }

    const settlementAmountPaise =
      settlement &&
      Number.isSafeInteger(settlement.amount) &&
      settlement.amount > 0
        ? settlement.amount
        : null;
    if (
      paymentVisibility === "receiving_only" &&
      settlementAmountPaise === null
    ) {
      return jsonResponse({ error: "Payment information not found." }, 404);
    }

    const amountPaise =
      trip.currency === "INR" && settlementAmountPaise !== null
        ? settlementAmountPaise
        : undefined;
    const paymentUri = createUpiPaymentUri(
      recipient.upiId,
      recipient.name,
      amountPaise,
    );
    const qrCodeDataUrl = await QRCode.toDataURL(paymentUri, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 240,
    });

    return jsonResponse({
      paymentInfo: {
        upiId: recipient.upiId,
        paymentUri,
        qrCodeDataUrl,
        amountPaise: amountPaise ?? null,
        currency: amountPaise ? "INR" : null,
      },
    });
  } catch {
    console.error("Trip payment information could not be loaded.");
    return jsonResponse(
      { error: "We could not load payment information right now." },
      500,
    );
  }
}
