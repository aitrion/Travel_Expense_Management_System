import { Buffer } from "node:buffer";

export const PASSWORD_RESET_OTP_EXPIRY_SECONDS = 10 * 60;
export const PASSWORD_RESET_RESEND_COOLDOWN_SECONDS = 60;
export const PASSWORD_RESET_MAX_ATTEMPTS = 5;
export const PASSWORD_RESET_PROOF_EXPIRY_SECONDS = 5 * 60;

const MAX_PASSWORD_BYTES = 72;

export function canSendPasswordResetOtp(lastSentAt: Date, now: Date): boolean {
  return (
    now.getTime() - lastSentAt.getTime() >=
    PASSWORD_RESET_RESEND_COOLDOWN_SECONDS * 1000
  );
}

export function isPasswordResetOtpUsable(
  expiresAt: Date,
  attempts: number,
  now: Date,
): boolean {
  return (
    expiresAt.getTime() > now.getTime() &&
    attempts < PASSWORD_RESET_MAX_ATTEMPTS
  );
}

export function validateNewPassword(
  password: string,
  confirmPassword: string,
): string | null {
  if (
    password.length < 8 ||
    !/[A-Z]/.test(password) ||
    !/[a-z]/.test(password) ||
    !/[0-9]/.test(password) ||
    !/[^A-Za-z0-9]/.test(password) ||
    Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES
  ) {
    return "Use at least 8 characters with an uppercase letter, a lowercase letter, a number, and a special character. Passwords must not exceed 72 UTF-8 bytes.";
  }

  if (password !== confirmPassword) {
    return "The passwords do not match.";
  }

  return null;
}
