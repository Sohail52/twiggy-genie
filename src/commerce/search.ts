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

/** Words about a dish that are in no name or cuisine, so they would only empty the result. */
const NOT_IN_NAMES = new Set(
  (
    "spicy mild hot cheap light vegetarian jain food dish meal dinner lunch breakfast snack " +
    "something anything best good nice"
  ).split(" "),
);

/** The words of a query. A plural "s" is dropped so "biryanis" finds "Biryani". */
function queryWords(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => (word.length > 3 ? word.replace(/s$/, "") : word));
}

/** A number is matched whole, so "Dosa Junction 7" is not also "Dosa Junction 97". */
const inRestaurantName = (word: string) =>
  ilike(restaurants.name, /^\d+$/.test(word) ? `% ${word}` : `%${word}%`);

/** Whether a search names this restaurant, fully with other words or in part without. */
function isNamed(restaurantName: string, words: string[]): boolean {
  const name = queryWords(restaurantName);
  return name.every((word) => words.includes(word)) || words.every((word) => name.includes(word));
}

/** Every word must appear in the dish name, restaurant name or cuisine. */
function queryFilters(words: string[]): (SQL | undefined)[] {
  return words.map((word) => {
    const pattern = `%${word}%`;
    return or(
      ilike(dishes.name, pattern),
      inRestaurantName(word),
      ilike(restaurants.cuisine, pattern),
    );
  });
}

/** The profile's rules, plus allergens already stated for the current order. */
export async function rulesFor(userId: string, extra: readonly string[] = []) {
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

export function dishView(dish: DishRow, travel: number) {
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
export type DishView = ReturnType<typeof dishView>;

const COMPARE: Record<z.output<typeof searchInput>["sort"], (a: DishView, b: DishView) => number> =
  {
    rating: (a, b) => b.rating - a.rating,
    price: (a, b) => a.price - b.price,
    eta: (a, b) => a.etaMinutes - b.etaMinutes,
    spice: (a, b) => b.spiceLevel - a.spiceLevel,
  };

/** How many of the words are in the dish's own name. */
const wordsInName = (words: string[], { name }: DishView) =>
  words.filter((word) => name.toLowerCase().includes(word)).length;

const MAX_ALTERNATIVES = 5;

/**
 * Finds restaurants in the user's city together with the matching dishes they
 * may eat. What was left out is reported in `hidden`, so a caller can explain
 * "every match contains soy" or "it is closed" instead of "nothing found". When
 * nothing is left, `alternatives` has the closest dishes: any name and cuisine,
 * but the same price, spice, time, diet and allergen limits. A restaurant asked
 * for by name is found whatever cuisine or dish comes with it, and then
 * `onlyNameMatched` is true.
 */
export async function searchRestaurants(userId: string, rawInput: SearchInput) {
  const input = searchInput.parse(rawInput);
  const { profile, rules } = await rulesFor(userId, input.excludeAllergens);

  const limits: (SQL | undefined)[] = [eq(restaurants.city, profile.city)];
  if (input.minRating !== undefined) limits.push(gte(restaurants.rating, input.minRating));
  if (input.vegOnly) limits.push(eq(dishes.vegType, "veg"));
  if (input.maxPrice !== undefined) limits.push(lte(dishes.price, input.maxPrice));
  if (input.minSpice !== undefined) limits.push(gte(dishes.spiceLevel, input.minSpice));
  if (input.maxSpice !== undefined) limits.push(lte(dishes.spiceLevel, input.maxSpice));
  const allWords = queryWords(input.query ?? "");
  const words = allWords.filter((word) => !NOT_IN_NAMES.has(word));
  const wanted = queryFilters(words);
  if (input.cuisine) wanted.push(eq(restaurants.cuisine, input.cuisine));

  const matching = async (filters: (SQL | undefined)[]) => {
    const rows = await getDb()
      .select({ restaurant: safeRestaurantColumns, dish: dishes })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(and(...filters))
      .orderBy(dishes.id);
    return rows
      .map(({ restaurant, dish }) => ({
        restaurant,
        view: dishView(dish, travelMinutes(restaurant, profile)),
        blocks: blocksFor(dish, rules),
      }))
      .filter(({ view }) => view.etaMinutes <= (input.maxEtaMinutes ?? Infinity));
  };
  type Match = Awaited<ReturnType<typeof matching>>[number];

  const hidden = { byAllergen: 0, byDiet: 0 };
  const closed = new Map<string, string>();
  const found = new Map<string, { restaurant: Match["restaurant"]; dishes: DishView[] }>();
  let matches = await matching([...limits, ...wanted]);
  let onlyNameMatched = false;
  if (matches.length === 0 && words.length > 1) {
    // "Dosa Junction 7" sells desserts, not dosas, so its name with a guessed
    // cuisine or dish finds nothing. It must not look as if it did not exist.
    matches = (await matching(limits)).filter(({ restaurant }) => isNamed(restaurant.name, words));
    onlyNameMatched = matches.length > 0;
  }
  for (const { restaurant, view, blocks } of matches) {
    if (!restaurant.isOpen && !input.includeClosed) {
      closed.set(restaurant.id, restaurant.name);
      continue;
    }
    if (blocks.length > 0) {
      if (blocks.some((block) => block.code === "ALLERGEN_BLOCKED")) hidden.byAllergen++;
      if (blocks.some((block) => block.code === "DIET_BLOCKED")) hidden.byDiet++;
      continue;
    }
    const entry = found.get(restaurant.id) ?? { restaurant, dishes: [] };
    entry.dishes.push(view);
    found.set(restaurant.id, entry);
  }

  // A salad at "Biryani Hub" matches "biryani", but real biryanis come first.
  const compare = (a: DishView, b: DishView) =>
    wordsInName(words, b) - wordsInName(words, a) || COMPARE[input.sort](a, b);
  const results = [...found.values()].map(({ restaurant, dishes: views }) => ({
    ...restaurantView(restaurant),
    matchingDishes: views.length,
    dishes: views.sort(compare).slice(0, input.dishesPerRestaurant),
  }));
  results.sort(({ rating: ratingA, dishes: [a] }, { rating: ratingB, dishes: [b] }) =>
    input.sort === "rating"
      ? wordsInName(words, b) - wordsInName(words, a) || ratingB - ratingA
      : compare(a, b),
  );

  const alternatives: (DishView & { restaurant: { id: string; name: string } })[] = [];
  if (results.length === 0 && wanted.length > 0) {
    const safe = (await matching(limits)).filter(
      ({ restaurant, blocks }) => restaurant.isOpen && blocks.length === 0,
    );
    // Sweets are often rated best, but they are no substitute for a meal.
    const isSweet = ({ restaurant }: Match) =>
      Number(input.cuisine !== "Desserts" && restaurant.cuisine === "Desserts");
    const closest = (a: Match, b: Match) =>
      wordsInName(words, b.view) - wordsInName(words, a.view) ||
      isSweet(a) - isSweet(b) ||
      compare(a.view, b.view);
    const names = new Set<string>();
    for (const { restaurant, view } of safe.sort(closest)) {
      // "Idli Sambar (Large)" and "Idli Sambar" are one idea, not two.
      const name = view.name.replace(/ \(.*\)$/, "");
      if (names.has(name)) continue;
      names.add(name);
      alternatives.push({ ...view, restaurant: { id: restaurant.id, name: restaurant.name } });
      if (alternatives.length === MAX_ALTERNATIVES) break;
    }
  }

  return {
    city: profile.city,
    diet: profile.diet,
    avoidedAllergens: [...new Set(rules.allergens)].sort(),
    totalRestaurants: results.length,
    restaurants: results.slice(0, input.limit),
    alternatives,
    onlyNameMatched,
    ignoredWords: allWords.filter((word) => NOT_IN_NAMES.has(word)),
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
