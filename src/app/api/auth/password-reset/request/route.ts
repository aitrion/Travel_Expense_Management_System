import { NextResponse } from "next/server";
import {
  issuePasswordResetOtp,
  PasswordResetEmailDeliveryError,
} from "@/lib/password-reset";
import { connectToDatabase } from "@/lib/mongodb";
import UserModel from "@/models/User";

export const runtime = "nodejs";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GENERIC_MESSAGE =
  "If a verified account exists for this email, a password reset code has been requested.";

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
    const user = await UserModel.findOne({
      email,
      isEmailVerified: true,
    })
      .select("_id name email")
      .exec();

    if (user) {
      try {
        await issuePasswordResetOtp({
          id: user._id.toString(),
          name: user.name,
          email: user.email,
        });
      } catch (error) {
        if (!(error instanceof PasswordResetEmailDeliveryError)) {
          throw error;
        }
        console.error("Password reset email could not be delivered.");
      }
    }

    return NextResponse.json({ message: GENERIC_MESSAGE });
  } catch {
    console.error("Password reset request failed.");
    return NextResponse.json(
      { error: "We could not process your request right now. Please try again." },
      { status: 500 },
    );
  }
}
