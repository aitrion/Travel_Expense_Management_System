"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

type VerificationResponse = {
  message?: string;
  error?: string;
  retryAfterSeconds?: number;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function maskEmail(email: string): string {
  const [localPart, domain] = email.split("@");
  return `${localPart[0]}${"*".repeat(Math.max(3, localPart.length - 1))}@${domain}`;
}

export default function VerifyEmailForm({
  initialResendSeconds,
  initialDeliveryFailed,
  initialInvitationToken,
}: {
  initialResendSeconds: number;
  initialDeliveryFailed: boolean;
  initialInvitationToken?: string | null;
}) {
  const [email, setEmail] = useState("");
  const [maskedEmail, setMaskedEmail] = useState("");
  const [emailInput, setEmailInput] = useState("");
  const [emailLoaded, setEmailLoaded] = useState(false);
  const [invitationToken, setInvitationToken] = useState(
    initialInvitationToken ?? "",
  );
  const [otp, setOtp] = useState("");
  const [error, setError] = useState(
    initialDeliveryFailed
      ? "Your account was created, but the verification email could not be sent. Request a new code below."
      : "",
  );
  const [status, setStatus] = useState("");
  const [resendSeconds, setResendSeconds] = useState(initialResendSeconds);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [isVerified, setIsVerified] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const pendingEmail = window.sessionStorage
          .getItem("pendingVerificationEmail")
          ?.trim()
          .toLowerCase();

        if (
          pendingEmail &&
          pendingEmail.length <= 254 &&
          EMAIL_PATTERN.test(pendingEmail)
        ) {
          setEmail(pendingEmail);
          setMaskedEmail(maskEmail(pendingEmail));
        }
        const pendingInvitationToken = initialInvitationToken
          ? null
          : window.sessionStorage
              .getItem("pendingInvitationToken")
              ?.trim();
        if (
          pendingInvitationToken &&
          /^[A-Za-z0-9_-]{43}$/.test(pendingInvitationToken)
        ) {
          setInvitationToken(pendingInvitationToken);
        }
      } catch {
        setEmail("");
      }

      setEmailLoaded(true);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [initialInvitationToken]);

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

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatus("");
    setIsVerifying(true);

    try {
      const response = await fetch("/api/email-verification/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, otp }),
      });
      const result = (await response.json()) as VerificationResponse;

      if (!response.ok) {
        setError(result.error ?? "We could not verify this code.");
        return;
      }

      try {
        window.sessionStorage.removeItem("pendingVerificationEmail");
      } catch {
        // Verification succeeded on the server even if browser storage is unavailable.
      }
      setIsVerified(true);
      setStatus(result.message ?? "Your email is verified.");
    } catch {
      setError("We could not verify your email right now. Please try again.");
    } finally {
      setIsVerifying(false);
    }
  }

  const loginHref = invitationToken
    ? `/login?${new URLSearchParams({
        callbackUrl: `/invitations/accept/${invitationToken}`,
        ...(email ? { email } : {}),
      }).toString()}`
    : "/login";
  const registerHref = invitationToken
    ? `/register?${new URLSearchParams({
        invite: invitationToken,
        ...(email ? { email } : {}),
      }).toString()}`
    : "/register";

  function handleEmailSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedEmail = emailInput.trim().toLowerCase();

    if (normalizedEmail.length > 254 || !EMAIL_PATTERN.test(normalizedEmail)) {
      setError("Enter a valid email address.");
      return;
    }

    setEmail(normalizedEmail);
    setMaskedEmail(maskEmail(normalizedEmail));
    setResendSeconds(0);
    setError("");

    try {
      window.sessionStorage.setItem(
        "pendingVerificationEmail",
        normalizedEmail,
      );
    } catch {
      setStatus("Keep this page open while you complete verification.");
    }
  }

  async function handleResend() {
    setError("");
    setStatus("");
    setIsResending(true);

    try {
      const response = await fetch("/api/email-verification/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = (await response.json()) as VerificationResponse;

      if (response.status === 429) {
        setResendSeconds(result.retryAfterSeconds ?? 60);
        setError(result.error ?? "Please wait before requesting another code.");
        return;
      }

      if (!response.ok) {
        setError(result.error ?? "We could not send a new code.");
        return;
      }

      setResendSeconds(60);
      setStatus(
        result.message ??
          "If your account needs verification, a new code has been requested.",
      );
    } catch {
      setError("We could not send a new code right now. Please try again.");
    } finally {
      setIsResending(false);
    }
  }

  if (isVerified) {
    return (
      <div className="space-y-5">
        <p
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm text-emerald-800"
        >
          {status}
        </p>
        <Link
          href={loginHref}
          className="flex h-12 w-full items-center justify-center rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition hover:bg-indigo-700"
        >
          Continue to sign in
        </Link>
      </div>
    );
  }

  if (!emailLoaded) {
    return (
      <p role="status" className="text-sm text-slate-600">
        Loading verification details...
      </p>
    );
  }

  if (!email) {
    return (
      <form onSubmit={handleEmailSubmit} className="space-y-4">
        <p className="text-sm text-slate-600">
          Enter the email address you used to register.
        </p>
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
          >
            {error}
          </p>
        )}
        {status && (
          <p role="status" className="text-sm text-slate-600">
            {status}
          </p>
        )}
        <div>
          <label
            htmlFor="verification-email"
            className="mb-2 block text-sm font-medium text-slate-700"
          >
            Email address
          </label>
          <input
            id="verification-email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            value={emailInput}
            onChange={(event) => setEmailInput(event.target.value)}
            className="h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
          />
        </div>
        <button
          type="submit"
          className="flex h-12 w-full items-center justify-center rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          Continue
        </button>
        <p className="text-center text-sm text-slate-600">
          <Link
            href={registerHref}
            className="font-semibold text-indigo-700 hover:text-indigo-800"
          >
            Back to registration
          </Link>
        </p>
      </form>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-600">
        Enter the 6-digit code sent to{" "}
        <span className="font-medium text-slate-800">{maskedEmail}</span>. The
        code expires in 10 minutes.
      </p>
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
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800"
        >
          {status}
        </p>
      )}
      <form onSubmit={handleVerify} className="space-y-4">
        <div>
          <label
            htmlFor="otp"
            className="mb-2 block text-sm font-medium text-slate-700"
          >
            Verification code
          </label>
          <input
            id="otp"
            name="otp"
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
            className="h-14 w-full rounded-lg border border-slate-300 bg-white px-3 text-center text-xl font-semibold tracking-[0.5em] text-slate-900 outline-none transition placeholder:text-slate-300 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
          />
        </div>
        <button
          type="submit"
          disabled={isVerifying || otp.length !== 6}
          className="flex h-12 w-full items-center justify-center rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition hover:bg-indigo-700 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {isVerifying ? "Verifying..." : "Verify email"}
        </button>
      </form>
      <div className="border-t border-slate-100 pt-4 text-center">
        <button
          type="button"
          onClick={handleResend}
          disabled={isResending || resendSeconds > 0}
          className="text-sm font-semibold text-indigo-700 hover:text-indigo-800 disabled:cursor-not-allowed disabled:text-slate-400"
        >
          {isResending
            ? "Requesting code..."
            : resendSeconds > 0
              ? `Resend code in ${resendSeconds}s`
              : "Resend OTP"}
        </button>
        <p className="mt-3 text-sm text-slate-600">
          Already verified?{" "}
          <Link
            href={loginHref}
            className="font-semibold text-indigo-700 hover:text-indigo-800"
          >
            Return to login
          </Link>
        </p>
      </div>
    </div>
  );
}
