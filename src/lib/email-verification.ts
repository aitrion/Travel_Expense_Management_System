import "server-only";

import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import { Resend } from "resend";
import EmailVerificationModel from "@/models/EmailVerification";

export const EMAIL_OTP_EXPIRY_SECONDS = 10 * 60;
export const EMAIL_OTP_RESEND_COOLDOWN_SECONDS = 60;
export const EMAIL_OTP_MAX_ATTEMPTS = 5;

const OTP_HASH_ROUNDS = 10;

export interface VerificationRecipient {
  id: string;
  name: string;
  email: string;
}

export class VerificationEmailDeliveryError extends Error {
  constructor() {
    super("Verification email could not be delivered.");
    this.name = "VerificationEmailDeliveryError";
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

function getResendWaitSeconds(lastSentAt: Date, now: Date): number {
  const remaining =
    EMAIL_OTP_RESEND_COOLDOWN_SECONDS * 1000 -
    (now.getTime() - lastSentAt.getTime());
  return Math.max(1, Math.ceil(remaining / 1000));
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

async function deliverVerificationEmail(
  recipient: VerificationRecipient,
  otp: string,
): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();

  if (!apiKey || !from) {
    throw new VerificationEmailDeliveryError();
  }

  const resend = new Resend(apiKey);
  const escapedName = escapeHtml(recipient.name);
  const html = `
    <div style="background:#f8fafc;padding:40px 16px;font-family:Arial,sans-serif;color:#0f172a">
      <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:36px">
        <p style="margin:0 0 8px;color:#4338ca;font-size:12px;font-weight:700;letter-spacing:1px">TRAVEL EXPENSES</p>
        <h1 style="margin:0 0 16px;font-size:24px">Verify your email</h1>
        <p style="margin:0 0 24px;color:#475569;line-height:1.6">Hi ${escapedName}, use this one-time code to finish creating your account.</p>
        <div style="padding:18px;background:#eef2ff;border-radius:12px;text-align:center;font-size:32px;font-weight:700;letter-spacing:8px;color:#3730a3">${otp}</div>
        <p style="margin:24px 0 0;color:#475569;line-height:1.6">This code expires in 10 minutes. Do not share it with anyone.</p>
        <p style="margin:24px 0 0;color:#94a3b8;font-size:12px">If you did not create this account, you can ignore this email.</p>
      </div>
    </div>
  `;

  try {
    const { error } = await resend.emails.send({
      from,
      to: recipient.email,
      subject: "Verify your Travel Expenses account",
      html,
      text: `Hi ${recipient.name}, your Travel Expenses verification code is ${otp}. It expires in 10 minutes. Do not share this code.`,
    });

    if (error) {
      throw new VerificationEmailDeliveryError();
    }
  } catch {
    throw new VerificationEmailDeliveryError();
  }
}

export async function issueVerificationOtp(
  recipient: VerificationRecipient,
): Promise<{ sent: true } | { sent: false; retryAfterSeconds: number }> {
  const now = new Date();
  const current = await EmailVerificationModel.findOne({
    user: recipient.id,
  }).exec();

  if (current) {
    const retryAfterSeconds = getResendWaitSeconds(current.lastSentAt, now);
    if (
      now.getTime() - current.lastSentAt.getTime() <
      EMAIL_OTP_RESEND_COOLDOWN_SECONDS * 1000
    ) {
      return { sent: false, retryAfterSeconds };
    }
  }

  const otp = randomInt(100000, 1000000).toString();
  const otpHash = await bcrypt.hash(otp, OTP_HASH_ROUNDS);
  const expiresAt = new Date(
    now.getTime() + EMAIL_OTP_EXPIRY_SECONDS * 1000,
  );
  const cooldownCutoff = new Date(
    now.getTime() - EMAIL_OTP_RESEND_COOLDOWN_SECONDS * 1000,
  );

  if (current) {
    const updated = await EmailVerificationModel.findOneAndUpdate(
      { _id: current._id, lastSentAt: { $lte: cooldownCutoff } },
      {
        $set: {
          otpHash,
          expiresAt,
          attempts: 0,
          lastSentAt: now,
        },
      },
      { new: true },
    ).exec();

    if (!updated) {
      const latest = await EmailVerificationModel.findOne({
        user: recipient.id,
      })
        .select("lastSentAt")
        .exec();
      return {
        sent: false,
        retryAfterSeconds: latest
          ? getResendWaitSeconds(latest.lastSentAt, new Date())
          : EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
      };
    }
  } else {
    try {
      await EmailVerificationModel.create({
        user: recipient.id,
        otpHash,
        expiresAt,
        attempts: 0,
        lastSentAt: now,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return {
          sent: false,
          retryAfterSeconds: EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
        };
      }

      throw error;
    }
  }

  try {
    await deliverVerificationEmail(recipient, otp);
  } catch {
    await EmailVerificationModel.deleteOne({
      user: recipient.id,
      otpHash,
    }).exec();
    throw new VerificationEmailDeliveryError();
  }

  return { sent: true };
}
