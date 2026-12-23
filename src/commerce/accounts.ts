import { and, eq, gt, lt } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { carts, profiles, sessions, users } from "@/db/schema";
import { parseAllergens } from "./allergens";
import { CommerceError } from "./errors";
import { CITY_CENTRE, resolveAddress } from "./locations";
import { hashPassword, verifyPassword } from "./passwords";
import { hashToken, newToken } from "./tokens";
import { DIETS } from "./types";

const SESSION_MS = 14 * 24 * 60 * 60 * 1000;

export const profileInput = z.object({
  name: z.string().trim().min(1).max(80),
  addressLine: z.string().trim().min(3).max(200),
  city: z.string().max(40),
  area: z.string().max(60),
  diet: z.enum(DIETS),
  allergens: z.array(z.string().max(40)).max(20),
  budget: z.number().int().min(50).max(100_000),
});
export type ProfileInput = z.infer<typeof profileInput>;

export const signupInput = z.object({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(8, "Use at least 8 characters.").max(200),
  profile: profileInput,
});

export const loginInput = z.object({
  email: z.string().max(254).trim().toLowerCase(),
  password: z.string().max(200),
});

export type Profile = typeof profiles.$inferSelect;

function profileColumns(input: ProfileInput) {
  const address = resolveAddress({
    city: input.city,
    area: input.area,
    line: input.addressLine,
  });
  return {
    name: input.name,
    addressLine: address.line,
    area: address.area,
    city: address.city,
    lat: address.lat,
    lng: address.lng,
    diet: input.diet,
    allergens: parseAllergens(input.allergens),
    budget: input.budget,
  };
}

/** Creates the user with their profile and empty cart, or nothing at all. */
async function createUser(
  account: typeof users.$inferInsert,
  profile: ReturnType<typeof profileColumns>,
): Promise<string> {
  return getDb().transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values(account)
      .onConflictDoNothing({ target: users.email })
      .returning({ id: users.id });
    if (!user) {
      throw new CommerceError("EMAIL_TAKEN", "An account with this email already exists.");
    }
    await tx.insert(profiles).values({ userId: user.id, ...profile });
    await tx.insert(carts).values({ userId: user.id });
    return user.id;
  });
}

export async function signUp(input: z.infer<typeof signupInput>): Promise<string> {
  const profile = profileColumns(input.profile);
  const passwordHash = await hashPassword(input.password);
  return createUser({ email: input.email, passwordHash }, profile);
}

/** The profile our automated graders send. Field names are fixed by the brief. */
export const evalProfileInput = z.object({
  diet: z.enum(DIETS),
  allergens: z.array(z.string().max(40)).max(20).default([]),
  city: z.string().max(40),
  budget: z.number().int().positive().max(100_000).default(500),
});

/** Creates a user who has no email or password, so nobody can log in as them. */
export async function createEvalUser(input: z.infer<typeof evalProfileInput>): Promise<string> {
  const profile = profileColumns({
    ...input,
    name: "Eval user",
    addressLine: "1 Test Street",
    area: CITY_CENTRE,
  });
  return createUser({ isEval: true }, profile);
}

// Checked when the email is unknown, so that both failures take equally long
// and response times do not reveal who has an account.
let decoyHash: Promise<string> | undefined;

export async function logIn(input: z.infer<typeof loginInput>): Promise<string> {
  const [user] = await getDb().select().from(users).where(eq(users.email, input.email));
  const stored = user?.passwordHash ?? (await (decoyHash ??= hashPassword("decoy")));
  const matches = await verifyPassword(input.password, stored);
  if (!user?.passwordHash || !matches) {
    throw new CommerceError("INVALID_CREDENTIALS", "Email or password is incorrect.");
  }
  return user.id;
}

export async function createSession(userId: string) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_MS);
  const db = getDb();
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await db.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt });
  return { token, expiresAt };
}

/** Who a session belongs to, and when they logged in. */
export async function findSession(token: string) {
  const [session] = await getDb()
    .select({ userId: sessions.userId, expiresAt: sessions.expiresAt })
    .from(sessions)
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())));
  if (!session) return null;
  const loggedInAt = new Date(session.expiresAt.getTime() - SESSION_MS);
  return { userId: session.userId, loggedInAt };
}

export async function endSession(token: string): Promise<void> {
  await getDb()
    .delete(sessions)
    .where(eq(sessions.tokenHash, hashToken(token)));
}

export async function getProfile(userId: string): Promise<Profile> {
  const [profile] = await getDb().select().from(profiles).where(eq(profiles.userId, userId));
  if (!profile) throw new CommerceError("NOT_FOUND", "Profile not found.");
  return profile;
}

export async function updateProfile(userId: string, input: ProfileInput): Promise<Profile> {
  const [profile] = await getDb()
    .update(profiles)
    .set(profileColumns(input))
    .where(eq(profiles.userId, userId))
    .returning();
  if (!profile) throw new CommerceError("NOT_FOUND", "Profile not found.");
  return profile;
}
