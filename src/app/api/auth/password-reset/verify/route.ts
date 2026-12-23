import { randomBytes, createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import {
  isPasswordResetOtpUsable,
  PASSWORD_RESET_MAX_ATTEMPTS,
  PASSWORD_RESET_PROOF_EXPIRY_SECONDS,
} from "@/lib/password-reset-policy";
import PasswordResetModel from "@/models/PasswordReset";
import UserModel from "@/models/User";

export const runtime = "nodejs";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVALID_CODE_MESSAGE = "This code is invalid or has expired.";
const RESET_PROOF_COOKIE = "password-reset-proof";
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: INVALID_CODE_MESSAGE },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  if (!isRecord(body)) {
    return NextResponse.json(
      { error: INVALID_CODE_MESSAGE },
      { status: 400, headers: PRIVATE_HEADERS },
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
    return NextResponse.json(
      { error: INVALID_CODE_MESSAGE },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  try {
    await connectToDatabase();
    const user = await UserModel.findOne({
      email,
      isEmailVerified: true,
    })
      .select("_id")
      .exec();
    const now = new Date();
    const reset = user
      ? await PasswordResetModel.findOne({ user: user._id }).exec()
      : null;

    if (
      !reset ||
      !isPasswordResetOtpUsable(reset.otpExpiresAt, reset.attempts, now) ||
      reset.verifiedAt
    ) {
      return NextResponse.json(
        { error: INVALID_CODE_MESSAGE },
        { status: 400, headers: PRIVATE_HEADERS },
      );
    }

    const matches = await bcrypt.compare(otp, reset.otpHash);
    if (!matches) {
      await PasswordResetModel.findOneAndUpdate(
        {
          _id: reset._id,
          otpHash: reset.otpHash,
          attempts: { $lt: PASSWORD_RESET_MAX_ATTEMPTS },
          otpExpiresAt: { $gt: now },
          verifiedAt: null,
        },
        { $inc: { attempts: 1 } },
        { new: true },
      ).exec();

      return NextResponse.json(
        { error: INVALID_CODE_MESSAGE },
        { status: 400, headers: PRIVATE_HEADERS },
      );
    }

    const token = randomBytes(32).toString("base64url");
    const resetTokenExpiresAt = new Date(
      Math.min(
        reset.otpExpiresAt.getTime(),
        now.getTime() + PASSWORD_RESET_PROOF_EXPIRY_SECONDS * 1000,
      ),
    );
    const verified = await PasswordResetModel.findOneAndUpdate(
      {
        _id: reset._id,
        otpHash: reset.otpHash,
        attempts: { $lt: PASSWORD_RESET_MAX_ATTEMPTS },
        otpExpiresAt: { $gt: now },
        verifiedAt: null,
      },
      {
        $set: {
          verifiedAt: now,
          resetTokenHash: hashToken(token),
          resetTokenExpiresAt,
        },
      },
      { new: true },
    ).exec();

    if (!verified) {
      return NextResponse.json(
        { error: INVALID_CODE_MESSAGE },
        { status: 400, headers: PRIVATE_HEADERS },
      );
    }

    const response = NextResponse.json(
      { verified: true },
      { headers: PRIVATE_HEADERS },
    );
    response.cookies.set(RESET_PROOF_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/api/auth/password-reset",
      maxAge: PASSWORD_RESET_PROOF_EXPIRY_SECONDS,
    });
    return response;
  } catch {
    console.error("Password reset code verification failed.");
    return NextResponse.json(
      { error: "We could not verify this code right now. Please try again." },
      { status: 500, headers: PRIVATE_HEADERS },
    );
  }
}
