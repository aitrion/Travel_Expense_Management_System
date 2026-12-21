import { redirect } from "next/navigation";
import AuthShell from "@/components/auth/AuthShell";
import LoginForm from "@/components/auth/LoginForm";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { normalizeInvitationEmail } from "@/lib/trip-invitations";

const INVITATION_CALLBACK_PATTERN =
  /^\/invitations\/accept\/([A-Za-z0-9_-]{43})$/;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    callbackUrl?: string | string[];
    email?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const requestedCallbackUrl =
    typeof params.callbackUrl === "string" ? params.callbackUrl : null;
  const callbackMatch =
    requestedCallbackUrl
      ? INVITATION_CALLBACK_PATTERN.exec(requestedCallbackUrl)
      : null;
  const callbackUrl = callbackMatch && requestedCallbackUrl
    ? requestedCallbackUrl
    : "/dashboard";
  const invitationToken = callbackMatch?.[1] ?? null;
  const invitationEmail = normalizeInvitationEmail(
    typeof params.email === "string" ? params.email : null,
  );

  if (await getAuthenticatedUser()) {
    redirect(callbackUrl);
  }

  return (
    <AuthShell
      title="Welcome back"
      description="Sign in to pick up where your next trip takes you."
    >
      <LoginForm
        callbackUrl={callbackUrl}
        invitationToken={invitationToken}
        invitationEmail={invitationEmail}
      />
    </AuthShell>
  );
}
