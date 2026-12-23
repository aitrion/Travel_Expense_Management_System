import Link from "next/link";
import AuthShell from "@/components/auth/AuthShell";
import ForgotPasswordForm from "@/components/auth/ForgotPasswordForm";

export default function ForgotPasswordPage() {
  return (
    <AuthShell
      title="Reset your password"
      description="We'll help you securely regain access to your account."
    >
      <ForgotPasswordForm />
      <p className="mt-5 text-center text-sm text-slate-600">
        Remember your password?{" "}
        <Link
          href="/login"
          className="font-semibold text-indigo-700 hover:text-indigo-800"
        >
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
