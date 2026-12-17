import { redirect } from "next/navigation";
import AuthShell from "@/components/auth/AuthShell";
import LoginForm from "@/components/auth/LoginForm";
import { getAuthenticatedUser } from "@/lib/auth-session";

export default async function LoginPage() {
  if (await getAuthenticatedUser()) {
    redirect("/dashboard");
  }

  return (
    <AuthShell
      title="Welcome back"
      description="Sign in to pick up where your next trip takes you."
    >
      <LoginForm />
    </AuthShell>
  );
}
