import AuthShell from "@/components/auth/AuthShell";
import VerifyEmailForm from "@/components/auth/VerifyEmailForm";

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{
    delivery?: string;
    resendIn?: string;
    invite?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const invitationToken =
    typeof params.invite === "string" &&
    /^[A-Za-z0-9_-]{43}$/.test(params.invite)
      ? params.invite
      : null;
  const parsedCooldown = Number.parseInt(params.resendIn ?? "60", 10);
  const initialResendSeconds =
    params.delivery === "failed"
      ? 0
      : Number.isFinite(parsedCooldown)
        ? Math.min(60, Math.max(0, parsedCooldown))
        : 60;

  return (
    <AuthShell
      title="Verify your email"
      description="One quick step before you can sign in."
    >
      <VerifyEmailForm
        initialResendSeconds={initialResendSeconds}
        initialDeliveryFailed={params.delivery === "failed"}
        initialInvitationToken={invitationToken}
      />
    </AuthShell>
  );
}
