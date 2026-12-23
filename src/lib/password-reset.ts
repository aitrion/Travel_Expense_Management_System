import "server-only";

import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import { sendEmail } from "@/lib/email";
import {
  canSendPasswordResetOtp,
  PASSWORD_RESET_OTP_EXPIRY_SECONDS,
  PASSWORD_RESET_RESEND_COOLDOWN_SECONDS,
} from "@/lib/password-reset-policy";
import PasswordResetModel from "@/models/PasswordReset";

const OTP_HASH_ROUNDS = 10;

export interface PasswordResetRecipient {
  id: string;
  name: string;
  email: string;
}

export class PasswordResetEmailDeliveryError extends Error {
  constructor() {
    super("Password reset email could not be delivered.");
    this.name = "PasswordResetEmailDeliveryError";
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

export async function issuePasswordResetOtp(
  recipient: PasswordResetRecipient,
): Promise<boolean> {
  const now = new Date();
  const current = await PasswordResetModel.findOne({
    user: recipient.id,
  }).exec();

  if (current && !canSendPasswordResetOtp(current.lastSentAt, now)) {
    return false;
  }

  const otp = randomInt(100000, 1000000).toString();
  const otpHash = await bcrypt.hash(otp, OTP_HASH_ROUNDS);
  const otpExpiresAt = new Date(
    now.getTime() + PASSWORD_RESET_OTP_EXPIRY_SECONDS * 1000,
  );
  const cooldownCutoff = new Date(
    now.getTime() - PASSWORD_RESET_RESEND_COOLDOWN_SECONDS * 1000,
  );
  const resetData = {
    otpHash,
    otpExpiresAt,
    attempts: 0,
    lastSentAt: now,
    verifiedAt: null,
    resetTokenHash: null,
    resetTokenExpiresAt: null,
  };

  if (current) {
    const updated = await PasswordResetModel.findOneAndUpdate(
      { _id: current._id, lastSentAt: { $lte: cooldownCutoff } },
      { $set: resetData },
      { new: true },
    ).exec();

    if (!updated) {
      return false;
    }
  } else {
    try {
      await PasswordResetModel.create({
        user: recipient.id,
        ...resetData,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return false;
      }

      throw error;
    }
  }

  const escapedName = escapeHtml(recipient.name);
  try {
    await sendEmail({
      to: recipient.email,
      subject: "Reset your Travel Expenses password",
      html: `
        <div style="background:#f8fafc;padding:40px 16px;font-family:Arial,sans-serif;color:#0f172a">
          <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:36px">
            <p style="margin:0 0 8px;color:#4338ca;font-size:12px;font-weight:700;letter-spacing:1px">TRAVEL EXPENSES</p>
            <h1 style="margin:0 0 16px;font-size:24px">Reset your password</h1>
            <p style="margin:0 0 24px;color:#475569;line-height:1.6">Hi ${escapedName}, use this one-time code to reset your password.</p>
            <div style="padding:18px;background:#eef2ff;border-radius:12px;text-align:center;font-size:32px;font-weight:700;letter-spacing:8px;color:#3730a3">${otp}</div>
            <p style="margin:24px 0 0;color:#475569;line-height:1.6">This code expires in 10 minutes. Do not share it with anyone.</p>
            <p style="margin:24px 0 0;color:#94a3b8;font-size:12px">If you did not request a password reset, you can ignore this email.</p>
          </div>
        </div>
      `,
      text: `Hi ${recipient.name}, your Travel Expenses password reset code is ${otp}. It expires in 10 minutes. Do not share this code.`,
    });
  } catch {
    await PasswordResetModel.deleteOne({
      user: recipient.id,
      otpHash,
    }).exec();
    throw new PasswordResetEmailDeliveryError();
  }

  return true;
}
