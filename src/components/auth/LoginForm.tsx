"use client";

import Link from "next/link";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import PasswordField from "@/components/auth/PasswordField";

export default function LoginForm({
  callbackUrl = "/dashboard",
  invitationToken,
  invitationEmail,
}: {
  callbackUrl?: string;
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

    const formData = new FormData(event.currentTarget);
    try {
      const result = await signIn("credentials", {
        email: formData.get("email")?.toString() ?? "",
        password: formData.get("password")?.toString() ?? "",
        redirect: false,
        callbackUrl,
      });

      if (!result || result.error) {
        setError("Invalid email or password.");
        setIsSubmitting(false);
        return;
      }

      router.replace(callbackUrl);
      router.refresh();
    } catch {
      setError("We could not sign you in right now. Please try again.");
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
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
          placeholder="you@example.com"
          className="h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
        />
      </div>
      <PasswordField
        id="password"
        name="password"
        label="Password"
        autoComplete="current-password"
      />
      <p className="-mt-3 text-right text-sm">
        <Link
          href="/forgot-password"
          className="font-semibold text-indigo-700 hover:text-indigo-800"
        >
          Forgot password?
        </Link>
      </p>
      <button
        type="submit"
        disabled={isSubmitting}
        className="flex h-12 w-full items-center justify-center rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition hover:bg-indigo-700 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-70"
      >
        {isSubmitting ? (
          <>
            <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            Signing in...
          </>
        ) : (
          "Sign in"
        )}
      </button>
      <p className="text-center text-sm text-slate-600">
        New to Travel Expenses?{" "}
        <Link
          href={
            invitationToken
              ? `/register?invite=${invitationToken}${
                  invitationEmail
                    ? `&email=${encodeURIComponent(invitationEmail)}`
                    : ""
                }`
              : "/register"
          }
          className="font-semibold text-indigo-700 hover:text-indigo-800"
        >
          Create an account
        </Link>
      </p>
    </form>
  );
}
