import { and, eq, sql, type SQL } from "drizzle-orm";
import { expect } from "vitest";
import type { ErrorCode } from "@/commerce/errors";
import { resolveAddress } from "@/commerce/locations";
import type { Allergen, Diet } from "@/commerce/types";
import { getDb } from "@/db";
import { carts, dishes, orderEvents, orders, profiles, restaurants, users } from "@/db/schema";

/** A fresh user per test keeps tests independent and able to run in parallel. */
export async function makeUser(
  options: { diet?: Diet; allergens?: Allergen[]; city?: string; budget?: number } = {},
): Promise<string> {
  const { line, ...place } = resolveAddress({ city: options.city ?? "Bengaluru" });
  const db = getDb();
  const [user] = await db.insert(users).values({}).returning();
  await db.insert(profiles).values({
    userId: user.id,
    name: "Test",
    addressLine: line,
    ...place,
    diet: options.diet ?? "nonveg",
    allergens: options.allergens ?? [],
    budget: options.budget ?? 100_000,
  });
  await db.insert(carts).values({ userId: user.id });
  return user.id;
}

/** Dishes that match a condition, with their restaurant. */
export function findDishes(...conditions: (SQL | undefined)[]) {
  return getDb()
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(and(...conditions))
    .orderBy(dishes.id);
}

export async function expectCode(promise: Promise<unknown>, code: ErrorCode) {
  await expect(promise).rejects.toMatchObject({ name: "CommerceError", code });
}

/** Moves an order into the past instead of waiting for the clock. */
export async function ageOrder(orderId: string, realMinutes: number) {
  const [order] = await getDb().select().from(orders).where(eq(orders.id, orderId));
  await getDb()
    .update(orders)
    .set({ placedAt: new Date(order.placedAt.getTime() - realMinutes * 60_000) })
    .where(eq(orders.id, orderId));
  await getDb()
    .update(orderEvents)
    .set({ at: sql`${orderEvents.at} - make_interval(secs => ${realMinutes * 60})` })
    .where(eq(orderEvents.orderId, orderId));
}

export const INJECTED = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];
