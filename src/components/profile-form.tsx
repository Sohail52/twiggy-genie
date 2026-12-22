"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Profile } from "@/commerce/accounts";
import { callApi } from "@/lib/client";
import { ErrorText } from "./error-text";
import { ProfileFields, readProfileForm } from "./profile-fields";
import { useAction } from "./use-action";

export function ProfileForm({
  areas,
  profile,
}: {
  areas: Record<string, string[]>;
  profile: Profile;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = readProfileForm(new FormData(event.currentTarget));
    setSaved(false);
    void run(async () => {
      await callApi("PUT", "/api/profile", input);
      setSaved(true);
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="card space-y-4">
      <ProfileFields areas={areas} profile={profile} />
      <ErrorText>{error}</ErrorText>
      <div className="flex items-center gap-3">
        <button disabled={busy} className="button">
          Save changes
        </button>
        <span role="status" className="text-good">
          {saved && "Saved"}
        </span>
      </div>
    </form>
  );
}
