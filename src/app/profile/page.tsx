import { getProfile } from "@/commerce/accounts";
import { areasByCity } from "@/commerce/locations";
import { ProfileForm } from "@/components/profile-form";
import { requireUser } from "@/lib/session";

export default async function ProfilePage() {
  const profile = await getProfile(await requireUser());
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-4 text-3xl font-bold">Profile</h1>
      <ProfileForm areas={areasByCity()} profile={profile} />
    </div>
  );
}
