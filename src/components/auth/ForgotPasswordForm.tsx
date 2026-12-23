"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import PasswordField from "@/components/auth/PasswordField";

type PasswordResetStep = "request" | "verify" | "reset" | "complete";
type PasswordResetResponse = {
  message?: string;
  error?: string;
  verified?: boolean;
};

const PASSWORD_PATTERN =
  "(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{8,72}";

export default function ForgotPasswordForm() {
  const [step, setStep] = useState<PasswordResetStep>("request");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [resendSeconds, setResendSeconds] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (resendSeconds <= 0) {
      return;
    }

    const timer = window.setTimeout(
      () => setResendSeconds((seconds) => Math.max(0, seconds - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  async function requestCode(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setError("");
    setStatus("");
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/password-reset/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = (await response.json()) as PasswordResetResponse;
      if (!response.ok) {
        setError(result.error ?? "We could not request a reset code.");
        return;
      }

      setStep("verify");
      setOtp("");
      setResendSeconds(60);
      setStatus(
        result.message ??
          "If a verified account exists for this email, a reset code has been requested.",
      );
    } catch {
      setError("We could not request a reset code right now. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatus("");
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/password-reset/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, otp }),
      });
      const result = (await response.json()) as PasswordResetResponse;
      if (!response.ok || !result.verified) {
        setError(result.error ?? "We could not verify this code.");
        return;
      }

      setStep("reset");
      setOtp("");
    } catch {
      setError("We could not verify this code right now. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatus("");
    setIsSubmitting(true);
    const formData = new FormData(event.currentTarget);

    try {
      const response = await fetch("/api/auth/password-reset/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: formData.get("newPassword"),
          confirmPassword: formData.get("confirmNewPassword"),
        }),
      });
      const result = (await response.json()) as PasswordResetResponse;
      if (!response.ok) {
        setError(result.error ?? "We could not reset your password.");
        return;
      }

      setStep("complete");
      setStatus(
        result.message ??
          "Your password has been reset. Sign in with your new password.",
      );
    } catch {
      setError("We could not reset your password right now. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (step === "complete") {
    return (
      <div className="space-y-5">
        <p
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm text-emerald-800"
        >
          {status}
        </p>
        <Link
          href="/login"
          className="flex h-12 w-full items-center justify-center rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          Continue to sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      {status && (
        <p
          role="status"
          className="rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2.5 text-sm text-indigo-800"
        >
          {status}
        </p>
      )}

      {step === "request" && (
        <form onSubmit={(event) => void requestCode(event)} className="space-y-4">
          <label
            htmlFor="reset-email"
            className="block text-sm font-medium text-slate-700"
          >
            Email address
            <input
              id="reset-email"
              type="email"
              autoComplete="email"
              maxLength={254}
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-2 h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
            />
          </label>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex h-12 w-full items-center justify-center rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {isSubmitting ? "Requesting code..." : "Send reset code"}
          </button>
        </form>
      )}

      {step === "verify" && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Enter the 6-digit code sent to{" "}
            <span className="font-medium text-slate-800">{email}</span>.
          </p>
          <form onSubmit={verifyCode} className="space-y-4">
            <label
              htmlFor="reset-otp"
              className="block text-sm font-medium text-slate-700"
            >
              One-time code
              <input
                id="reset-otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                value={otp}
                onChange={(event) =>
                  setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="000000"
                className="mt-2 h-14 w-full rounded-lg border border-slate-300 bg-white px-3 text-center text-xl font-semibold tracking-[0.5em] text-slate-900 outline-none placeholder:text-slate-300 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
              />
            </label>
            <button
              type="submit"
              disabled={isSubmitting || otp.length !== 6}
              className="flex h-12 w-full items-center justify-center rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {isSubmitting ? "Verifying..." : "Verify code"}
            </button>
          </form>
          <button
            type="button"
            onClick={() => void requestCode()}
            disabled={isSubmitting || resendSeconds > 0}
            className="w-full text-center text-sm font-semibold text-indigo-700 hover:text-indigo-800 disabled:cursor-not-allowed disabled:text-slate-400"
          >
            {resendSeconds > 0
              ? `Request another code in ${resendSeconds}s`
              : "Request another code"}
          </button>
        </div>
      )}

      {step === "reset" && (
        <form onSubmit={resetPassword} className="space-y-4">
          <p className="text-sm text-slate-600">
            Choose a new password for your account.
          </p>
          <PasswordField
            id="newPassword"
            name="newPassword"
            label="New password"
            autoComplete="new-password"
            minLength={8}
            pattern={PASSWORD_PATTERN}
          />
          <PasswordField
            id="confirmNewPassword"
            name="confirmNewPassword"
            label="Confirm new password"
            autoComplete="new-password"
            minLength={8}
          />
          <p className="-mt-2 text-xs leading-5 text-slate-500">
            Use at least 8 characters with uppercase and lowercase letters, a
            number, and a special character. Passwords can use up to 72 UTF-8
            bytes.
          </p>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex h-12 w-full items-center justify-center rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {isSubmitting ? "Saving password..." : "Reset password"}
          </button>
        </form>
      )}
    </div>
  );
}
