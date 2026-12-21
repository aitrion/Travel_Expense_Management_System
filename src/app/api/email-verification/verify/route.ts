import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { connectToDatabase } from "@/lib/mongodb";
import {
  EMAIL_OTP_MAX_ATTEMPTS,
} from "@/lib/email-verification";
import EmailVerificationModel from "@/models/EmailVerification";
import UserModel from "@/models/User";

export const runtime = "nodejs";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVALID_CODE_MESSAGE = "This code is invalid or has expired.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Please submit a valid verification code." },
      { status: 400 },
    );
  }

  if (!isRecord(body)) {
    return NextResponse.json(
      { error: "Please submit a valid verification code." },
      { status: 400 },
    );
  }

  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const otp = typeof body.otp === "string" ? body.otp.trim() : "";

  if (
    email.length > 254 ||
    !EMAIL_PATTERN.test(email) ||
    !/^\d{6}$/.test(otp)
  ) {
    return NextResponse.json({ error: INVALID_CODE_MESSAGE }, { status: 400 });
  }

  try {
    await connectToDatabase();

    const user = await UserModel.findOne({ email })
      .select("_id isEmailVerified")
      .exec();
    if (!user || user.isEmailVerified) {
      return NextResponse.json(
        { error: INVALID_CODE_MESSAGE },
        { status: 400 },
      );
    }

    const verification = await EmailVerificationModel.findOne({
      user: user._id,
    }).exec();
    const now = new Date();

    if (
      !verification ||
      verification.expiresAt <= now ||
      verification.attempts >= EMAIL_OTP_MAX_ATTEMPTS
    ) {
      return NextResponse.json(
        {
          error:
            verification?.attempts &&
            verification.attempts >= EMAIL_OTP_MAX_ATTEMPTS
              ? "Too many incorrect attempts. Request a new code."
              : INVALID_CODE_MESSAGE,
        },
        {
          status:
            verification?.attempts &&
            verification.attempts >= EMAIL_OTP_MAX_ATTEMPTS
              ? 429
              : 400,
        },
      );
    }

    const matches = await bcrypt.compare(otp, verification.otpHash);
    if (!matches) {
      const failedAttempt = await EmailVerificationModel.findOneAndUpdate(
        {
          _id: verification._id,
          attempts: { $lt: EMAIL_OTP_MAX_ATTEMPTS },
          expiresAt: { $gt: now },
        },
        { $inc: { attempts: 1 } },
        { new: true },
      ).exec();

      if (!failedAttempt || failedAttempt.attempts >= EMAIL_OTP_MAX_ATTEMPTS) {
        return NextResponse.json(
          { error: "Too many incorrect attempts. Request a new code." },
          { status: 429 },
        );
      }

      return NextResponse.json({ error: INVALID_CODE_MESSAGE }, { status: 400 });
    }

    const consumed = await EmailVerificationModel.findOneAndDelete({
      _id: verification._id,
      attempts: { $lt: EMAIL_OTP_MAX_ATTEMPTS },
      expiresAt: { $gt: now },
    }).exec();

    if (!consumed) {
      return NextResponse.json(
        { error: INVALID_CODE_MESSAGE },
        { status: 400 },
      );
    }

    const update = await UserModel.updateOne(
      { _id: user._id, isEmailVerified: false },
      { $set: { isEmailVerified: true } },
    ).exec();

    if (update.matchedCount !== 1) {
      return NextResponse.json(
        { error: INVALID_CODE_MESSAGE },
        { status: 400 },
      );
    }

    return NextResponse.json({
      message: "Your email is verified. You can now sign in.",
    });
  } catch {
    console.error("Email verification request failed.");
    return NextResponse.json(
      { error: "We could not verify your email right now. Please try again." },
      { status: 500 },
    );
  }
}
