import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import {
  getFinalSettlementSnapshot,
  lockActiveTripForSettlement,
} from "@/lib/trip-settlements";
import {
  canCreateTripSettlement,
  isPositivePaiseAmount,
} from "@/lib/settlement-workflow";
import { isTripCompleted } from "@/lib/trip-lifecycle";
import SettlementModel from "@/models/Settlement";
import TripMemberModel from "@/models/TripMember";
import UserModel from "@/models/User";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

function isObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ tripId: string }> },
) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const { tripId } = await params;
  if (!isObjectId(tripId) || !isObjectId(sessionUser.id)) {
    return jsonResponse({ error: "Trip not found." }, 404);
  }

  try {
    await connectToDatabase();
    const membership = await TripMemberModel.exists({
      trip: tripId,
      user: sessionUser.id,
      status: "active",
    });
    if (!membership) {
      return jsonResponse({ error: "Trip not found." }, 404);
    }

    const settlements = await SettlementModel.find({ trip: tripId })
      .select("fromUser toUser amount status note createdAt")
      .sort({ createdAt: -1, _id: -1 })
      .lean()
      .exec();
    const userIds = [
      ...new Set(
        settlements.flatMap((settlement) => [
          settlement.fromUser.toString(),
          settlement.toUser.toString(),
        ]),
      ),
    ];
    const users = await UserModel.find({ _id: { $in: userIds } })
      .select("name")
      .lean()
      .exec();
    const namesById = new Map(
      users.map((user) => [user._id.toString(), user.name]),
    );

    return jsonResponse({
      settlements: settlements.map((settlement) => {
        const fromUser = settlement.fromUser.toString();
        const toUser = settlement.toUser.toString();
        return {
          id: settlement._id.toString(),
          fromUser: {
            userId: fromUser,
            name: namesById.get(fromUser) ?? "Former member",
          },
          toUser: {
            userId: toUser,
            name: namesById.get(toUser) ?? "Former member",
          },
          amount: settlement.amount,
          status: settlement.status,
          note: settlement.note ?? "",
          date: settlement.createdAt.toISOString(),
        };
      }),
    });
  } catch (error) {
    console.error("Trip settlements could not be loaded.", error);
    return jsonResponse(
      { error: "We could not load trip settlements right now." },
      500,
    );
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ tripId: string }> },
) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const { tripId } = await params;
  if (!isObjectId(tripId) || !isObjectId(sessionUser.id)) {
    return jsonResponse({ error: "Trip not found." }, 404);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Submit valid payment details." }, 400);
  }
  if (
    !isRecord(body) ||
    Object.keys(body).some(
      (key) => !["toUser", "amount", "note"].includes(key),
    ) ||
    typeof body.toUser !== "string" ||
    !isObjectId(body.toUser)
  ) {
    return jsonResponse(
      { error: "Choose another active trip member as the recipient." },
      400,
    );
  }
  const recipientId = body.toUser.toLowerCase();
  if (recipientId === sessionUser.id.toLowerCase()) {
    return jsonResponse(
      { error: "You cannot record a payment to yourself." },
      400,
    );
  }
  const amountPaise = body.amount;
  if (!isPositivePaiseAmount(amountPaise)) {
    return jsonResponse(
      { error: "Amount must be a positive integer number of paise." },
      400,
    );
  }
  if (
    body.note !== undefined &&
    (typeof body.note !== "string" || body.note.trim().length > 500)
  ) {
    return jsonResponse(
      { error: "Payment note must be 500 characters or fewer." },
      400,
    );
  }

  let session: mongoose.ClientSession | undefined;
  const resultState: {
    outcome:
      | "created"
      | "not-found"
      | "trip-closed"
      | "invalid-members"
      | "invalid-obligation";
    settlementId?: string;
  } = { outcome: "not-found" };
  try {
    await connectToDatabase();
    const transactionSession = await mongoose.startSession();
    session = transactionSession;
    await transactionSession.withTransaction(async () => {
      resultState.outcome = "not-found";
      resultState.settlementId = undefined;

      const membership = await TripMemberModel.exists({
        trip: tripId,
        user: sessionUser.id,
        status: "active",
      }).session(transactionSession);
      if (!membership) return;

      const activeTrip = await lockActiveTripForSettlement(
        tripId,
        transactionSession,
      );
      if (!activeTrip) {
        resultState.outcome = "trip-closed";
        return;
      }

      const activeMembers = await TripMemberModel.find({
        trip: tripId,
        user: { $in: [sessionUser.id, recipientId] },
        status: "active",
      })
        .select("user")
        .session(transactionSession)
        .lean()
        .exec();
      const activeMemberIds = new Set(
        activeMembers.map((member) => member.user.toString()),
      );
      if (
        !activeMemberIds.has(sessionUser.id.toLowerCase()) ||
        !activeMemberIds.has(recipientId)
      ) {
        resultState.outcome = "invalid-members";
        return;
      }

      const finalTrip = isTripCompleted(activeTrip.status, activeTrip.endDate);
      const snapshot = finalTrip
        ? await getFinalSettlementSnapshot(tripId, transactionSession)
        : null;
      if (
        !canCreateTripSettlement(
          finalTrip,
          snapshot?.plan ?? null,
          sessionUser.id.toLowerCase(),
          recipientId,
          amountPaise,
        )
      ) {
        resultState.outcome = "invalid-obligation";
        return;
      }

      const [settlement] = await SettlementModel.create(
        [
          {
            trip: tripId,
            fromUser: sessionUser.id,
            toUser: recipientId,
            amount: amountPaise,
            status: "pending",
            ...(typeof body.note === "string" && body.note.trim()
              ? { note: body.note.trim() }
              : {}),
          },
        ],
        { session: transactionSession },
      );
      resultState.settlementId = settlement._id.toString();
      resultState.outcome = "created";
    });

    if (resultState.outcome === "trip-closed") {
      return jsonResponse(
        { error: "This trip no longer accepts settlement changes." },
        409,
      );
    }
    if (resultState.outcome === "invalid-members") {
      return jsonResponse(
        { error: "The sender and recipient must be active trip members." },
        400,
      );
    }
    if (resultState.outcome === "invalid-obligation") {
      return jsonResponse(
        {
          error:
            "Final-trip payments must be for an outstanding bill and cannot exceed its remaining amount.",
        },
        409,
      );
    }
    if (resultState.outcome !== "created" || !resultState.settlementId) {
      return jsonResponse({ error: "Trip not found." }, 404);
    }
    return jsonResponse(
      { settlementId: resultState.settlementId, status: "pending" },
      201,
    );
  } catch (error) {
    console.error("Trip settlement creation failed.", error);
    return jsonResponse(
      { error: "We could not record this payment right now." },
      500,
    );
  } finally {
    await session?.endSession();
  }
}
