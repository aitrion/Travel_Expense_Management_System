import mongoose from "mongoose";
import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import { createUpiPaymentUri, UPI_ID_PATTERN } from "@/lib/profile";
import { getTripMemberPaymentVisibility } from "@/lib/trip-payment-privacy";
import {
  buildPaymentInfoPayload,
  canViewPaymentInformation,
  hasPaymentContact,
  normalizePaymentContacts,
} from "@/lib/settlement-workflow";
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
  const requestedAmount = new URL(request.url).searchParams.get("amountPaise");
  const requestedAmountPaise =
    requestedAmount && /^\d+$/.test(requestedAmount)
      ? Number(requestedAmount)
      : null;
  if (
    requestedAmount !== null &&
    (!requestedAmountPaise ||
      !Number.isSafeInteger(requestedAmountPaise) ||
      requestedAmountPaise <= 0)
  ) {
    return jsonResponse({ error: "Payment amount is invalid." }, 400);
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
          .select("name upiId mobileNumber")
          .exec(),
      ]);

    if (!trip || !requesterMembership || !recipientMembership || !recipient) {
      return jsonResponse({ error: "Payment information not found." }, 404);
    }

    const paymentVisibility =
      await getTripMemberPaymentVisibility(recipientMembership);
    if (!paymentVisibility) {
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
      !canViewPaymentInformation(
        paymentVisibility,
        settlementAmountPaise !== null,
      )
    ) {
      return jsonResponse(
        {
          error:
            paymentVisibility === "receiving_only"
              ? "This member's privacy setting requires a pending payment before their details can be shown."
              : "Payment details are unavailable under this member's privacy setting.",
          requiresPendingSettlement: paymentVisibility === "receiving_only",
        },
        paymentVisibility === "receiving_only" ? 403 : 404,
      );
    }

    const contacts = normalizePaymentContacts(
      recipient.upiId && UPI_ID_PATTERN.test(recipient.upiId)
        ? recipient.upiId
        : null,
      recipient.mobileNumber,
    );
    if (!hasPaymentContact(contacts)) {
      return jsonResponse(
        { error: "This member has not added payment details to their profile." },
        404,
      );
    }

    const amountPaise = settlementAmountPaise ?? requestedAmountPaise;
    const paymentUri =
      contacts.upiId === null
        ? null
        : createUpiPaymentUri(
            contacts.upiId,
            recipient.name,
            trip.currency === "INR" ? amountPaise ?? undefined : undefined,
          );
    const qrCodeDataUrl = paymentUri
      ? await QRCode.toDataURL(paymentUri, {
          errorCorrectionLevel: "M",
          margin: 2,
          width: 240,
        })
      : null;

    return jsonResponse({
      paymentInfo: buildPaymentInfoPayload(
        contacts,
        qrCodeDataUrl,
        paymentUri,
        amountPaise ?? null,
        amountPaise !== null ? trip.currency : null,
      ),
    });
  } catch {
    console.error("Trip payment information could not be loaded.");
    return jsonResponse(
      { error: "We could not load payment information right now." },
      500,
    );
  }
}
