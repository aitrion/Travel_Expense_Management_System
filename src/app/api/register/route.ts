import { Buffer } from "node:buffer";
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import {
  EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
  issueVerificationOtp,
  VerificationEmailDeliveryError,
} from "@/lib/email-verification";
import { connectToDatabase } from "@/lib/mongodb";
import UserModel from "@/models/User";

export const runtime = "nodejs";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PASSWORD_BYTES = 72;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Please submit valid registration details." },
      { status: 400 },
    );
  }

  if (!isRecord(body)) {
    return NextResponse.json(
      { error: "Please submit valid registration details." },
      { status: 400 },
    );
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const confirmPassword =
    typeof body.confirmPassword === "string" ? body.confirmPassword : "";

  if (!name || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name)) {
    return NextResponse.json(
      { error: "Enter your name using 1 to 100 characters." },
      { status: 400 },
    );
  }

  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return NextResponse.json(
      { error: "Enter a valid email address." },
      { status: 400 },
    );
  }

  if (
    password.length < 8 ||
    !/[A-Z]/.test(password) ||
    !/[a-z]/.test(password) ||
    !/[0-9]/.test(password) ||
    !/[^A-Za-z0-9]/.test(password) ||
    Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES
  ) {
    return NextResponse.json(
      {
        error:
          "Use at least 8 characters with an uppercase letter, a lowercase letter, a number, and a special character. Passwords must not exceed 72 UTF-8 bytes.",
      },
      { status: 400 },
    );
  }

  if (password !== confirmPassword) {
    return NextResponse.json(
      { error: "The passwords do not match." },
      { status: 400 },
    );
  }

  try {
    await connectToDatabase();

    const existingUser = await UserModel.exists({ email });
    if (existingUser) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 },
      );
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await UserModel.create({ name, email, passwordHash });

    let delivery: Awaited<ReturnType<typeof issueVerificationOtp>>;
    try {
      delivery = await issueVerificationOtp({
        id: user._id.toString(),
        name: user.name,
        email: user.email,
      });
    } catch (error) {
      if (error instanceof VerificationEmailDeliveryError) {
        return NextResponse.json(
          {
            error:
              "Your account was created, but we could not send the verification email. Please request a new code.",
            verificationRequired: true,
          },
          { status: 503 },
        );
      }

      throw error;
    }

    if (!delivery.sent) {
      return NextResponse.json(
        {
          error: "Please wait before requesting another verification code.",
          verificationRequired: true,
          retryAfterSeconds: delivery.retryAfterSeconds,
        },
        { status: 429 },
      );
    }

    return NextResponse.json(
      {
        message: "Your account has been created. Check your email to verify it.",
        verificationRequired: true,
        resendAfterSeconds: EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
      },
      { status: 201 },
    );
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    ) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 },
      );
    }

    console.error("Account registration failed.");
    return NextResponse.json(
      { error: "We could not create your account right now. Please try again." },
      { status: 500 },
    );
  }
}
