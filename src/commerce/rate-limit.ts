import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { rateLimits } from "@/db/schema";
import { CommerceError } from "./errors";

/**
 * Counts one attempt and refuses once there are more than `max` in the window.
 * It lives in Postgres because each serverless instance has its own memory.
 */
export async function rateLimit(key: string, max: number, windowSeconds: number) {
  const resetAt = sql`now() + make_interval(secs => ${windowSeconds})`;
  const [row] = await getDb()
    .insert(rateLimits)
    .values({ key, count: 1, resetAt })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.resetAt} < now() then 1 else ${rateLimits.count} + 1 end`,
        resetAt: sql`case when ${rateLimits.resetAt} < now() then ${resetAt} else ${rateLimits.resetAt} end`,
      },
    })
    .returning();
  if (row.count > max) {
    throw new CommerceError("RATE_LIMITED", "Too many attempts. Please try again later.");
  }
}
