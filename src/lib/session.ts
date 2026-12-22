import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createSession, endSession, userIdForSession } from "@/commerce/accounts";

const COOKIE = "twiggy_session";

export async function startSession(userId: string): Promise<void> {
  const { token, expiresAt } = await createSession(userId);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function stopSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await endSession(token);
  jar.delete(COOKIE);
}

/** The logged-in user, looked up at most once per request. */
export const currentUserId = cache(async (): Promise<string | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? userIdForSession(token) : null;
});

/** For pages: sends visitors who are not logged in to the login page. */
export async function requireUser(): Promise<string> {
  return (await currentUserId()) ?? redirect("/login");
}
