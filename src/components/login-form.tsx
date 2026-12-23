"use client";

import { useRouter } from "next/navigation";
import { callApi } from "@/lib/client";
import { ErrorText } from "./error-text";
import { useAction } from "./use-action";

export function LoginForm() {
  const router = useRouter();
  const { busy, error, run } = useAction();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      await callApi("POST", "/api/auth/login", {
        email: form.get("email"),
        password: form.get("password"),
      });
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
          autoComplete="current-password"
          className="field"
        />
      </label>
      <ErrorText>{error}</ErrorText>
      <button disabled={busy} className="button w-full">
        Log in
      </button>
    </form>
  );
}
