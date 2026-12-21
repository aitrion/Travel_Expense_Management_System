import ProfileManager from "@/components/profile/ProfileManager";
import { requireAuthenticatedUser } from "@/lib/auth-session";

export default async function ProfilePage() {
  await requireAuthenticatedUser();
  return <ProfileManager />;
}
