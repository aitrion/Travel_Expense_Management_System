import { redirect } from "next/navigation";
import AuthShell from "@/components/auth/AuthShell";
import RegisterForm from "@/components/auth/RegisterForm";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { normalizeInvitationEmail } from "@/lib/trip-invitations";

const INVITATION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{
    invite?: string | string[];
    email?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const invitationToken =
    typeof params.invite === "string" &&
    INVITATION_TOKEN_PATTERN.test(params.invite)
      ? params.invite
      : null;
  const invitationEmail = normalizeInvitationEmail(params.email);

  if (await getAuthenticatedUser()) {
    redirect(
      invitationToken
        ? `/invitations/accept/${invitationToken}`
        : "/dashboard",
    );
  }

  return (
    <AuthShell
      title="Create your account"
      description="Keep every trip and shared expense organized from day one."
    >
      <RegisterForm
        invitationToken={invitationToken}
        invitationEmail={invitationEmail}
      />
    </AuthShell>
  );
}
