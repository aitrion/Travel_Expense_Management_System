import assert from "node:assert/strict";
import test from "node:test";
import {
  canSendPasswordResetOtp,
  isPasswordResetOtpUsable,
  validateNewPassword,
} from "../src/lib/password-reset-policy.ts";
import { isAuthSessionVersionCurrent } from "../src/lib/auth-session-version.ts";
import { makeSessionCookieSessionOnly } from "../src/lib/session-cookie.ts";

test("password reset OTP policy enforces cooldown, expiry, and attempt limits", () => {
  const now = new Date("2025-06-01T00:01:00.000Z");
  assert.equal(
    canSendPasswordResetOtp(new Date(now.getTime() - 59_999), now),
    false,
  );
  assert.equal(
    canSendPasswordResetOtp(new Date(now.getTime() - 60_000), now),
    true,
  );
  assert.equal(
    isPasswordResetOtpUsable(new Date(now.getTime() + 1), 4, now),
    true,
  );
  assert.equal(
    isPasswordResetOtpUsable(new Date(now.getTime()), 0, now),
    false,
  );
  assert.equal(
    isPasswordResetOtpUsable(new Date(now.getTime() + 1), 5, now),
    false,
  );
});

test("password reset reuses registration password rules", () => {
  assert.equal(validateNewPassword("Strongpass1!", "Strongpass1!"), null);
  assert.match(
    validateNewPassword("weak", "weak") ?? "",
    /at least 8 characters/,
  );
  assert.equal(validateNewPassword("Strongpass1!", "Different1!"), "The passwords do not match.");
  assert.match(
    validateNewPassword("é".repeat(37) + "A1!", "é".repeat(37) + "A1!") ?? "",
    /72 UTF-8 bytes/,
  );
});

test("session version increments invalidate existing tokens but preserve legacy version zero", () => {
  assert.equal(isAuthSessionVersionCurrent(0, 0), true);
  assert.equal(isAuthSessionVersionCurrent(undefined, 0), true);
  assert.equal(isAuthSessionVersionCurrent(0, 1), false);
  assert.equal(isAuthSessionVersionCurrent(2, 2), true);
});

test("only live NextAuth session cookies lose persistent expiry attributes", () => {
  const cookie = "next-auth.session-token=abc; Path=/; Expires=Wed, 01 Jan 2031 00:00:00 GMT; HttpOnly";
  assert.equal(
    makeSessionCookieSessionOnly(cookie, "next-auth.session-token"),
    "next-auth.session-token=abc; Path=/; HttpOnly",
  );
  assert.equal(
    makeSessionCookieSessionOnly(
      "next-auth.session-token.0=chunk; Max-Age=3600; Path=/",
      "next-auth.session-token",
    ),
    "next-auth.session-token.0=chunk; Path=/",
  );
  assert.equal(
    makeSessionCookieSessionOnly(
      "next-auth.session-token=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/",
      "next-auth.session-token",
    ),
    "next-auth.session-token=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/",
  );
  assert.equal(
    makeSessionCookieSessionOnly(
      "password-reset-proof=secret; Max-Age=300; Path=/api/auth/password-reset",
      "next-auth.session-token",
    ),
    "password-reset-proof=secret; Max-Age=300; Path=/api/auth/password-reset",
  );
});
