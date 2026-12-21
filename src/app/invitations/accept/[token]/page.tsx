import type { Metadata } from "next";
import InvitationAcceptance from "@/components/trips/InvitationAcceptance";
import { getAuthenticatedUser } from "@/lib/auth-session";

export const metadata: Metadata = {
  title: "Trip invitation",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function AcceptInvitationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const user = await getAuthenticatedUser();

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 sm:px-6 sm:py-16">
      <section className="mx-auto max-w-2xl">
        <InvitationAcceptance
          token={token}
          viewerEmail={user?.email ?? null}
        />
      </section>
    </main>
  );
}
