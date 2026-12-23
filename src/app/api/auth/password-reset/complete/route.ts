import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import {
  isPasswordResetOtpUsable,
  validateNewPassword,
} from "@/lib/password-reset-policy";
import PasswordResetModel from "@/models/PasswordReset";
import UserModel from "@/models/User";

export const runtime = "nodejs";

const RESET_PROOF_COOKIE = "password-reset-proof";
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function getResetProof(request: Request): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) {
    return null;
  }

  const cookiePrefix = `${RESET_PROOF_COOKIE}=`;
  const cookie = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(cookiePrefix));
  return cookie ? cookie.slice(cookiePrefix.length) : null;
}

function clearResetProofCookie(response: NextResponse): void {
  response.cookies.set(RESET_PROOF_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/auth/password-reset",
    maxAge: 0,
  });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Submit a valid new password." },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  if (!isRecord(body)) {
    return NextResponse.json(
      { error: "Submit a valid new password." },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const password = typeof body.password === "string" ? body.password : "";
  const confirmPassword =
    typeof body.confirmPassword === "string" ? body.confirmPassword : "";
  const passwordError = validateNewPassword(password, confirmPassword);
  if (passwordError) {
    return NextResponse.json(
      { error: passwordError },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const resetProof = getResetProof(request);
  if (!resetProof || !/^[A-Za-z0-9_-]{43}$/.test(resetProof)) {
    return NextResponse.json(
      { error: "Your password reset session expired. Request a new code." },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  let session: mongoose.ClientSession | undefined;
  try {
    await connectToDatabase();
    const passwordHash = await bcrypt.hash(password, 12);
    const now = new Date();
    const resetTokenHash = hashToken(resetProof);
    const resultState = { completed: false };
    session = await mongoose.startSession();
    const transactionSession = session;

    await transactionSession.withTransaction(async () => {
      resultState.completed = false;
      const reset = await PasswordResetModel.findOne({
        resetTokenHash,
        verifiedAt: { $ne: null },
        resetTokenExpiresAt: { $gt: now },
        otpExpiresAt: { $gt: now },
      })
        .session(transactionSession)
        .exec();

      if (
        !reset ||
        !isPasswordResetOtpUsable(reset.otpExpiresAt, reset.attempts, now)
      ) {
        return;
      }

      const update = await UserModel.updateOne(
        { _id: reset.user, isEmailVerified: true },
        {
          $set: { passwordHash },
          $inc: { sessionVersion: 1 },
        },
        { session: transactionSession },
      ).exec();
      if (update.matchedCount !== 1) {
        return;
      }

      const consumed = await PasswordResetModel.deleteOne({
        _id: reset._id,
        resetTokenHash,
      })
        .session(transactionSession)
        .exec();
      if (consumed.deletedCount !== 1) {
        throw new Error("Password reset proof was already used.");
      }

      resultState.completed = true;
    });

    if (!resultState.completed) {
      return NextResponse.json(
        { error: "Your password reset session expired. Request a new code." },
        { status: 400, headers: PRIVATE_HEADERS },
      );
    }

    const response = NextResponse.json(
      { message: "Your password has been reset. Sign in with your new password." },
      { headers: PRIVATE_HEADERS },
    );
    clearResetProofCookie(response);
    return response;
  } catch {
    console.error("Password reset could not be completed.");
    return NextResponse.json(
      { error: "We could not reset your password right now. Please try again." },
      { status: 500, headers: PRIVATE_HEADERS },
    );
  } finally {
    await session?.endSession();
  }
}
