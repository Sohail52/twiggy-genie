"use client";

import { useRouter } from "next/navigation";
import { callApi } from "@/lib/client";
import { ErrorText } from "./error-text";
import { ProfileFields, readProfileForm } from "./profile-fields";
import { useAction } from "./use-action";

/** Logs in, or signs up when it is given the list of areas to choose from. */
export function AuthForm({ areas }: { areas?: Record<string, string[]> }) {
  const router = useRouter();
  const { busy, error, run } = useAction();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const login = { email: form.get("email"), password: form.get("password") };
    void run(async () => {
      if (areas) {
        await callApi("POST", "/api/auth/signup", { ...login, profile: readProfileForm(form) });
      } else {
        await callApi("POST", "/api/auth/login", login);
      }
      router.push("/");
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="card space-y-4">
      <label className="block">
        Email
        <input name="email" type="email" required autoComplete="email" className="field" />
      </label>
      <label className="block">
        Password
        <input
          name="password"
          type="password"
          required
          minLength={areas ? 8 : undefined}
          autoComplete={areas ? "new-password" : "current-password"}
          className="field"
        />
      </label>
      {areas && <ProfileFields areas={areas} />}
      <ErrorText>{error}</ErrorText>
      <button disabled={busy} className="button w-full">
        {areas ? "Create account" : "Log in"}
      </button>
    </form>
  );
}
