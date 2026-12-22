import { and, eq, gte, ilike, lte, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { carts, dishes, restaurants } from "@/db/schema";
import { getProfile } from "./accounts";
import { parseAllergens } from "./allergens";
import { CommerceError } from "./errors";
import { etaMinutes, travelMinutes } from "./eta";
import { blocksFor, type Block, type EaterRules } from "./guardrails";
import { safeRestaurantColumns } from "./safe-columns";
import { CUISINES } from "./types";

type DishRow = typeof dishes.$inferSelect;

export const searchInput = z.object({
  query: z.string().trim().max(100).optional(),
  cuisine: z.enum(CUISINES).optional(),
  vegOnly: z.boolean().optional(),
  maxPrice: z.number().int().positive().optional(),
  minRating: z.number().min(0).max(5).optional(),
  maxEtaMinutes: z.number().int().positive().optional(),
  minSpice: z.number().int().min(0).max(5).optional(),
  maxSpice: z.number().int().min(0).max(5).optional(),
  excludeAllergens: z.array(z.string().max(40)).max(20).optional(),
  includeClosed: z.boolean().optional(),
  sort: z.enum(["rating", "price", "eta", "spice"]).default("rating"),
  limit: z.number().int().min(1).max(20).default(10),
  dishesPerRestaurant: z.number().int().min(1).max(25).default(5),
});
export type SearchInput = z.input<typeof searchInput>;

/**
 * Splits a query into words that must all appear in the dish name, restaurant
 * name or cuisine. A plural "s" is dropped so "biryanis" finds "Biryani".
 */
function queryFilters(query: string): (SQL | undefined)[] {
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return words.map((word) => {
    const pattern = `%${word.length > 3 ? word.replace(/s$/, "") : word}%`;
    return or(
      ilike(dishes.name, pattern),
      ilike(restaurants.name, pattern),
      ilike(restaurants.cuisine, pattern),
    );
  });
}

/** The profile's rules, plus allergens already stated for the current order. */
async function rulesFor(userId: string, extra: readonly string[] = []) {
  const profile = await getProfile(userId);
  const [cart] = await getDb()
    .select({ extraAllergens: carts.extraAllergens })
    .from(carts)
    .where(eq(carts.userId, userId));
  const rules: EaterRules = {
    diet: profile.diet,
    allergens: [...profile.allergens, ...(cart?.extraAllergens ?? []), ...parseAllergens(extra)],
  };
  return { profile, rules };
}

function dishView(dish: DishRow, travel: number) {
  return {
    id: dish.id,
    name: dish.name,
    price: dish.price,
    vegType: dish.vegType,
    jainFriendly: dish.jainFriendly,
    spiceLevel: dish.spiceLevel,
    allergens: dish.allergens,
    rating: dish.rating,
    prepMinutes: dish.prepMinutes,
    etaMinutes: etaMinutes([dish.prepMinutes], travel),
  };
}
type DishView = ReturnType<typeof dishView>;

const COMPARE: Record<z.output<typeof searchInput>["sort"], (a: DishView, b: DishView) => number> =
  {
    rating: (a, b) => b.rating - a.rating,
    price: (a, b) => a.price - b.price,
    eta: (a, b) => a.etaMinutes - b.etaMinutes,
    spice: (a, b) => b.spiceLevel - a.spiceLevel,
  };

/**
 * Finds restaurants in the user's city together with the matching dishes they
 * may eat. What was left out is reported in `hidden`, so a caller can explain
 * "every match contains soy" or "it is closed" instead of "nothing found".
 */
export async function searchRestaurants(userId: string, rawInput: SearchInput) {
  const input = searchInput.parse(rawInput);
  const { profile, rules } = await rulesFor(userId, input.excludeAllergens);

  const filters: (SQL | undefined)[] = [eq(restaurants.city, profile.city)];
  if (input.cuisine) filters.push(eq(restaurants.cuisine, input.cuisine));
  if (input.minRating !== undefined) filters.push(gte(restaurants.rating, input.minRating));
  if (input.vegOnly) filters.push(eq(dishes.vegType, "veg"));
  if (input.maxPrice !== undefined) filters.push(lte(dishes.price, input.maxPrice));
  if (input.minSpice !== undefined) filters.push(gte(dishes.spiceLevel, input.minSpice));
  if (input.maxSpice !== undefined) filters.push(lte(dishes.spiceLevel, input.maxSpice));
  if (input.query) filters.push(...queryFilters(input.query));

  const rows = await getDb()
    .select({ restaurant: safeRestaurantColumns, dish: dishes })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(and(...filters))
    .orderBy(dishes.id);

  const hidden = { byAllergen: 0, byDiet: 0 };
  const closed = new Map<string, string>();
  const found = new Map<
    string,
    { restaurant: (typeof rows)[number]["restaurant"]; dishes: DishView[] }
  >();
  for (const { restaurant, dish } of rows) {
    const view = dishView(dish, travelMinutes(restaurant, profile));
    if (input.maxEtaMinutes !== undefined && view.etaMinutes > input.maxEtaMinutes) continue;
    if (!restaurant.isOpen && !input.includeClosed) {
      closed.set(restaurant.id, restaurant.name);
      continue;
    }
    const blocks = blocksFor(dish, rules);
    if (blocks.length > 0) {
      if (blocks.some((block) => block.code === "ALLERGEN_BLOCKED")) hidden.byAllergen++;
      if (blocks.some((block) => block.code === "DIET_BLOCKED")) hidden.byDiet++;
      continue;
    }
    const entry = found.get(restaurant.id) ?? { restaurant, dishes: [] };
    entry.dishes.push(view);
    found.set(restaurant.id, entry);
  }

  const compare = COMPARE[input.sort];
  const results = [...found.values()].map(({ restaurant, dishes: matches }) => ({
    ...restaurantView(restaurant),
    matchingDishes: matches.length,
    dishes: matches.sort(compare).slice(0, input.dishesPerRestaurant),
  }));
  results.sort((a, b) =>
    input.sort === "rating" ? b.rating - a.rating : compare(a.dishes[0], b.dishes[0]),
  );

  return {
    city: profile.city,
    diet: profile.diet,
    avoidedAllergens: [...new Set(rules.allergens)].sort(),
    totalRestaurants: results.length,
    restaurants: results.slice(0, input.limit),
    hidden: { ...hidden, closedRestaurants: [...closed.values()] },
  };
}
export type SearchResult = Awaited<ReturnType<typeof searchRestaurants>>;

function restaurantView(restaurant: Omit<typeof restaurants.$inferSelect, "description">) {
  return {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    rating: restaurant.rating,
    priceBand: restaurant.priceBand,
    isOpen: restaurant.isOpen,
    openHours: restaurant.openHours,
  };
}

/** The full menu, with every dish marked as orderable or not, and why. */
export async function getMenu(userId: string, restaurantId: string) {
  const { profile, rules } = await rulesFor(userId);
  const rows = await getDb()
    .select({ restaurant: safeRestaurantColumns, dish: dishes })
    .from(restaurants)
    .innerJoin(dishes, eq(dishes.restaurantId, restaurants.id))
    .where(eq(restaurants.id, restaurantId))
    .orderBy(dishes.id);
  if (rows.length === 0) {
    throw new CommerceError("NOT_FOUND", `There is no restaurant ${restaurantId}.`);
  }
  const { restaurant } = rows[0];
  const travel = travelMinutes(restaurant, profile);
  return {
    restaurant: restaurantView(restaurant),
    deliversToYou: restaurant.city === profile.city,
    dishes: rows.map(({ dish }) => {
      const blocks: Block[] = blocksFor(dish, rules);
      return { ...dishView(dish, travel), allowed: blocks.length === 0, blocks };
    }),
  };
}
export type Menu = Awaited<ReturnType<typeof getMenu>>;
