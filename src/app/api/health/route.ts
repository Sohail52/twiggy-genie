import { count } from "drizzle-orm";
import { getDb } from "@/db";
import { dishes, restaurants } from "@/db/schema";
import { publicRoute } from "@/lib/api";

export const dynamic = "force-dynamic";

/** Shows that the live site can reach its database and that it is seeded. */
export const GET = publicRoute(async () => {
  const [r] = await getDb().select({ n: count() }).from(restaurants);
  const [d] = await getDb().select({ n: count() }).from(dishes);
  return { ok: true, restaurants: r.n, dishes: d.n };
});
