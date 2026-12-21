"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import PasswordField from "@/components/auth/PasswordField";

type RegistrationResponse = {
  message?: string;
  error?: string;
  verificationRequired?: boolean;
  resendAfterSeconds?: number;
  retryAfterSeconds?: number;
};

export default function RegisterForm({
  invitationToken,
  invitationEmail,
}: {
  invitationToken?: string | null;
  invitationEmail?: string | null;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);

    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      try {
        if (invitationToken) {
          window.sessionStorage.setItem(
            "pendingInvitationToken",
            invitationToken,
          );
        } else {
          window.sessionStorage.removeItem("pendingInvitationToken");
        }
      } catch {
        // The invitation token is also carried to the verification page URL.
      }

      const response = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.get("name"),
          email: formData.get("email"),
          password: formData.get("password"),
          confirmPassword: formData.get("confirmPassword"),
        }),
      });
      const result = (await response.json()) as RegistrationResponse;
      const email =
        formData.get("email")?.toString().trim().toLowerCase() ?? "";

      if (result.verificationRequired) {
        try {
          window.sessionStorage.setItem("pendingVerificationEmail", email);
        } catch {
          // The verification page allows the email to be entered again.
        }
        const searchParams = new URLSearchParams();
        if (invitationToken) {
          searchParams.set("invite", invitationToken);
        }
        if (response.status === 503) {
          searchParams.set("delivery", "failed");
        } else {
          searchParams.set(
            "resendIn",
            String(result.retryAfterSeconds ?? result.resendAfterSeconds ?? 60),
          );
        }

        const query = searchParams.size ? `?${searchParams.toString()}` : "";
        router.push(`/verify-email${query}`);
        return;
      }

      if (!response.ok) {
        setError(result.error ?? "We could not create your account.");
        return;
      }

      setError("We could not start email verification. Please try again.");
    } catch {
      setError("We could not create your account right now. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {invitationToken && (
        <p className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-sm text-indigo-800">
          Create your account with the invited email address to join this trip.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      <div>
        <label
          htmlFor="name"
          className="mb-2 block text-sm font-medium text-slate-700"
        >
          Full name
        </label>
        <input
          id="name"
          name="name"
          type="text"
          autoComplete="name"
          required
          maxLength={100}
          placeholder="Your full name"
          className="h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
        />
      </div>
      <div>
        <label
          htmlFor="email"
          className="mb-2 block text-sm font-medium text-slate-700"
        >
          Email address
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          defaultValue={invitationEmail ?? ""}
          readOnly={Boolean(invitationToken && invitationEmail)}
          placeholder="you@example.com"
          className="h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
        />
      </div>
      <PasswordField
        id="password"
        name="password"
        label="Password"
        autoComplete="new-password"
        minLength={8}
        pattern="(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{8,72}"
      />
      <p className="-mt-3 text-xs leading-5 text-slate-500">
        Use at least 8 characters with uppercase and lowercase letters, a
        number, and a special character.
      </p>
      <PasswordField
        id="confirmPassword"
        name="confirmPassword"
        label="Confirm password"
        autoComplete="new-password"
        minLength={8}
      />
      <button
        type="submit"
        disabled={isSubmitting}
        className="flex h-12 w-full items-center justify-center rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition hover:bg-indigo-700 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-70"
      >
        {isSubmitting ? (
          <>
            <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            Creating account...
          </>
        ) : (
          "Create account"
        )}
      </button>
      <p className="text-center text-sm text-slate-600">
        Already have an account?{" "}
        <Link
          href={
            invitationToken
              ? `/login?callbackUrl=${encodeURIComponent(
                  `/invitations/accept/${invitationToken}`,
                )}${
                  invitationEmail
                    ? `&email=${encodeURIComponent(invitationEmail)}`
                    : ""
                }`
              : "/login"
          }
          className="font-semibold text-indigo-700 hover:text-indigo-800"
        >
          Sign in
        </Link>
      </p>
      <p className="text-center text-sm text-slate-600">
        Need to verify your email?{" "}
        <Link
          href={
            invitationToken
              ? `/verify-email?invite=${invitationToken}`
              : "/verify-email"
          }
          className="font-semibold text-indigo-700 hover:text-indigo-800"
        >
          Verify email
        </Link>
      </p>
    </form>
  );
}
