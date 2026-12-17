import { redirect } from "next/navigation";
import AuthShell from "@/components/auth/AuthShell";
import RegisterForm from "@/components/auth/RegisterForm";
import { getAuthenticatedUser } from "@/lib/auth-session";

export default async function RegisterPage() {
  if (await getAuthenticatedUser()) {
    redirect("/dashboard");
  }

  return (
    <AuthShell
      title="Create your account"
      description="Keep every trip and shared expense organized from day one."
    >
      <RegisterForm />
    </AuthShell>
  );
}
