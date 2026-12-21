import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import {
  issueVerificationOtp,
  VerificationEmailDeliveryError,
} from "@/lib/email-verification";
import UserModel from "@/models/User";

export const runtime = "nodejs";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GENERIC_MESSAGE =
  "If an unverified account exists for this email, a verification code has been requested.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Enter a valid email address." },
      { status: 400 },
    );
  }

  if (!isRecord(body)) {
    return NextResponse.json(
      { error: "Enter a valid email address." },
      { status: 400 },
    );
  }

  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return NextResponse.json(
      { error: "Enter a valid email address." },
      { status: 400 },
    );
  }

  try {
    await connectToDatabase();

    const user = await UserModel.findOne({ email })
      .select("_id name email isEmailVerified")
      .exec();

    if (!user || user.isEmailVerified) {
      return NextResponse.json({ message: GENERIC_MESSAGE });
    }

    const delivery = await issueVerificationOtp({
      id: user._id.toString(),
      name: user.name,
      email: user.email,
    });

    if (!delivery.sent) {
      return NextResponse.json(
        {
          error: "Please wait before requesting another verification code.",
          retryAfterSeconds: delivery.retryAfterSeconds,
        },
        { status: 429 },
      );
    }

    return NextResponse.json({ message: GENERIC_MESSAGE });
  } catch (error) {
    if (error instanceof VerificationEmailDeliveryError) {
      return NextResponse.json(
        {
          error:
            "We could not send a verification email right now. Please try again.",
        },
        { status: 503 },
      );
    }

    console.error("Verification email request failed.");
    return NextResponse.json(
      { error: "We could not process your request right now. Please try again." },
      { status: 500 },
    );
  }
}
