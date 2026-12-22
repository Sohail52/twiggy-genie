import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { apiTokens } from "@/db/schema";
import { CommerceError } from "./errors";

/** 256 random bits: far too many to guess, so a plain fast hash is enough. */
export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

const HOUR_MS = 60 * 60 * 1000;
export const EVAL_TOKEN_HOURS = 24;
export const USER_TOKEN_HOURS = 90 * 24;

export const tokenInput = z.object({ name: z.string().trim().min(1).max(60) });

/** The token itself is returned here and never again. */
export async function createApiToken(userId: string, name: string, hours: number) {
  const token = `twg_${newToken()}`;
  const expiresAt = new Date(Date.now() + hours * HOUR_MS);
  await getDb()
    .insert(apiTokens)
    .values({ userId, name, tokenHash: hashToken(token), expiresAt });
  return { token, expiresAt };
}

export async function userIdForApiToken(token: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ userId: apiTokens.userId })
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, hashToken(token)), gt(apiTokens.expiresAt, new Date())));
  return row?.userId ?? null;
}

export async function listApiTokens(userId: string) {
  return getDb()
    .select({
      id: apiTokens.id,
      name: apiTokens.name,
      createdAt: apiTokens.createdAt,
      expiresAt: apiTokens.expiresAt,
    })
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, userId), gt(apiTokens.expiresAt, new Date())))
    .orderBy(desc(apiTokens.createdAt));
}
export type ApiTokenInfo = Awaited<ReturnType<typeof listApiTokens>>[number];

/** Works at once: every MCP request looks its token up again. */
export async function revokeApiToken(userId: string, id: string): Promise<void> {
  const removed = z.uuid().safeParse(id).success
    ? await getDb()
        .delete(apiTokens)
        .where(and(eq(apiTokens.id, id), eq(apiTokens.userId, userId)))
        .returning({ id: apiTokens.id })
    : [];
  if (removed.length === 0) throw new CommerceError("NOT_FOUND", "Token not found.");
}
