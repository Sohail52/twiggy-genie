"use client";

import { useRouter } from "next/navigation";
import { callApi } from "@/lib/client";

export function LogoutButton() {
  const router = useRouter();
  async function logOut() {
    await callApi("POST", "/api/auth/logout");
    router.push("/");
    // Drops every page cached for the old user.
    router.refresh();
  }
  return (
    <button onClick={logOut} className="min-h-11 cursor-pointer px-3 text-muted hover:text-ink">
      Log out
    </button>
  );
}
