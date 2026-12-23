import { and, count, eq, like } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getMenu, searchRestaurants } from "@/commerce/search";
import type { Allergen, Diet } from "@/commerce/types";
import { getDb } from "@/db";
import { dishes, restaurants } from "@/db/schema";
import { expectCode, INJECTED, makeUser } from "./helpers";

const ALL = { limit: 20, dishesPerRestaurant: 25 } as const;

it("loads the whole dataset, including the closed restaurants", async () => {
  const db = getDb();
  const [r] = await db.select({ n: count() }).from(restaurants).where(like(restaurants.id, "R%"));
  const [d] = await db.select({ n: count() }).from(dishes).where(like(dishes.id, "D%"));
  const closed = await db
    .select()
    .from(restaurants)
    .where(and(like(restaurants.id, "R%"), eq(restaurants.isOpen, false)));
  expect([r.n, d.n, closed.length]).toEqual([120, 3000, 9]);
});

describe("search filters", () => {
  it("answers the brief's example", async () => {
    const user = await makeUser({ diet: "veg", allergens: ["peanut"] });
    const result = await searchRestaurants(user, {
      ...ALL,
      minSpice: 3,
      maxPrice: 300,
      maxEtaMinutes: 30,
    });
    const found = result.restaurants.flatMap((restaurant) => restaurant.dishes);
    // Counted separately from the raw files while planning.
    expect(found).toHaveLength(13);
    for (const dish of found) {
      expect(dish.vegType).toBe("veg");
      expect(dish.allergens).not.toContain("peanut");
      expect(dish.price).toBeLessThanOrEqual(300);
      expect(dish.spiceLevel).toBeGreaterThanOrEqual(3);
      expect(dish.etaMinutes).toBeLessThanOrEqual(30);
    }
  });

  it("filters by cuisine, rating and vegetarian, only in the user's city", async () => {
    const user = await makeUser({ city: "Pune" });
    const result = await searchRestaurants(user, {
      ...ALL,
      cuisine: "Chinese",
      minRating: 4,
      vegOnly: true,
    });
    expect(result.restaurants.length).toBeGreaterThan(0);
    for (const restaurant of result.restaurants) {
      expect(restaurant).toMatchObject({ city: "Pune", cuisine: "Chinese", isOpen: true });
      expect(restaurant.rating).toBeGreaterThanOrEqual(4);
      for (const dish of restaurant.dishes) expect(dish.vegType).toBe("veg");
    }
  });

  it("lists dishes with the word in their name before other dishes of a matching restaurant", async () => {
    const user = await makeUser({ city: "Hyderabad" });
    const { restaurants: found } = await searchRestaurants(user, { ...ALL, query: "biryani" });
    expect(found.some((restaurant) => /biryani/i.test(restaurant.name))).toBe(true);
    const isBiryani = found.map(({ dishes }) => dishes.map(({ name }) => /biryani/i.test(name)));
    expect(isBiryani[0][0]).toBe(true);
    for (const flags of [...isBiryani, isBiryani.map(([first]) => first)]) {
      expect(flags).toEqual([...flags].sort((a, b) => Number(b) - Number(a)));
    }
  });

  it("matches every word of a query, including plurals", async () => {
    const user = await makeUser({ city: "Mumbai" });
    const result = await searchRestaurants(user, { ...ALL, query: "chicken biryanis" });
    const names = result.restaurants.flatMap((r) => r.dishes.map((dish) => dish.name));
    expect(names).toHaveLength(23);
    for (const name of names) expect(name).toMatch(/Chicken Biryani/);
  });

  it("ignores words that no name contains, and says so", async () => {
    const user = await makeUser({ diet: "veg" });
    const plain = await searchRestaurants(user, { minSpice: 3 });
    const wordy = await searchRestaurants(user, { minSpice: 3, query: "spicy dinner" });
    expect(wordy.restaurants).toEqual(plain.restaurants);
    expect(wordy.ignoredWords).toEqual(["spicy", "dinner"]);
  });

  it("treats wildcard characters as plain text", async () => {
    const user = await makeUser();
    const everything = await searchRestaurants(user, ALL);
    const wildcard = await searchRestaurants(user, { ...ALL, query: "50%_off" });
    expect(everything.totalRestaurants).toBe(18);
    expect(wildcard.totalRestaurants).toBe(0);
  });

  it("finds a restaurant by name, whatever cuisine or dish was guessed for it", async () => {
    const user = await makeUser({ city: "Bengaluru" });
    for (const guess of [
      { query: "Dosa Junction 7", cuisine: "South Indian" as const },
      { query: "Dosa Junction 7 masala dosa" },
    ]) {
      const result = await searchRestaurants(user, { ...ALL, ...guess });
      expect(result.restaurants.map(({ id }) => id)).toEqual(["R007"]);
      expect(result.onlyNameMatched).toBe(true);
    }
    const real = await searchRestaurants(user, { ...ALL, query: "Dosa Junction 7 gulab jamun" });
    expect(real.onlyNameMatched).toBe(false);
    const inPune = await makeUser({ city: "Pune" });
    for (const guess of [
      { query: "Desi Darbar 65", cuisine: "Biryani" as const },
      { query: "Desi Darbar 65 biryani" },
    ]) {
      const { hidden } = await searchRestaurants(inPune, { ...ALL, ...guess });
      expect(hidden.closedRestaurants).toEqual(["Desi Darbar 65"]);
    }
  });

  it("hides closed restaurants unless asked", async () => {
    const user = await makeUser();
    const open = await searchRestaurants(user, ALL);
    const all = await searchRestaurants(user, { ...ALL, includeClosed: true });
    expect(all.totalRestaurants - open.totalRestaurants).toBe(2);
  });

  it("sorts by price", async () => {
    const user = await makeUser();
    const { restaurants: found } = await searchRestaurants(user, { ...ALL, sort: "price" });
    const cheapest = found.map((restaurant) => restaurant.dishes[0].price);
    expect(cheapest).toEqual([...cheapest].sort((a, b) => a - b));
  });
});

describe("search guardrails", () => {
  it("explains that all Chinese food contains soy, in every city", async () => {
    for (const city of ["Bengaluru", "Pune", "Chennai", "Mumbai"]) {
      const user = await makeUser({ diet: "veg", allergens: ["soy"], city });
      const result = await searchRestaurants(user, { ...ALL, cuisine: "Chinese" });
      expect(result.restaurants).toEqual([]);
      expect(result.hidden.byAllergen).toBeGreaterThan(0);
    }
  });

  it("applies allergens given only for this search", async () => {
    const user = await makeUser({ city: "Chennai" });
    const result = await searchRestaurants(user, {
      ...ALL,
      query: "prawn curry",
      excludeAllergens: ["prawns"],
    });
    expect(result.restaurants).toEqual([]);
    expect(result.hidden.byAllergen).toBeGreaterThan(0);
  });

  it("offers the closest safe dishes when nothing matches", async () => {
    const user = await makeUser({ city: "Mumbai", allergens: ["egg"] });
    const { restaurants: found, alternatives } = await searchRestaurants(user, {
      query: "egg fried rice",
      maxPrice: 300,
    });
    expect(found).toEqual([]);
    expect(alternatives[0].name).toContain("Fried Rice");
    expect(new Set(alternatives.map(({ name }) => name)).size).toBe(alternatives.length);
    for (const dish of alternatives) {
      expect(dish.allergens).not.toContain("egg");
      expect(dish.price).toBeLessThanOrEqual(300);
      expect(dish.restaurant.name).toBeTruthy();
    }
    expect((await searchRestaurants(user, { query: "biryani" })).alternatives).toEqual([]);
  });

  const cases: [Diet, Allergen[]][] = [
    ["jain", ["gluten"]],
    ["veg", ["dairy"]],
    ["eggetarian", ["peanut"]],
  ];
  it.each(cases)("shows a %s user avoiding %j nothing unsafe", async (diet, allergens) => {
    const user = await makeUser({ diet, allergens, city: "Delhi" });
    const result = await searchRestaurants(user, ALL);
    const found = result.restaurants.flatMap((restaurant) => restaurant.dishes);
    expect(found.length).toBeGreaterThan(0);
    for (const dish of found) {
      expect(dish.allergens).not.toContain(allergens[0]);
      expect(dish.vegType).not.toBe("nonveg");
      if (diet !== "eggetarian") expect(dish.vegType).toBe("veg");
      if (diet === "jain") expect(dish.jainFriendly).toBe(true);
    }
  });
});

describe("menu", () => {
  it("returns all 25 dishes of R001 and says why some are blocked", async () => {
    const user = await makeUser({ diet: "veg", allergens: ["tree_nut"] });
    const menu = await getMenu(user, "R001");
    expect(menu.dishes).toHaveLength(25);
    expect(menu.dishes.find((dish) => dish.id === "D0001")).toMatchObject({ allowed: true });
    expect(menu.dishes.find((dish) => dish.id === "D0002")?.blocks[0].code).toBe("DIET_BLOCKED");
    expect(menu.dishes.find((dish) => dish.id === "D0003")?.blocks[0].code).toBe(
      "ALLERGEN_BLOCKED",
    );
  });

  it("refuses an unknown restaurant", async () => {
    await expectCode(getMenu(await makeUser(), "R999"), "NOT_FOUND");
  });
});

it("never returns the text of an injected description", async () => {
  const forbidden = /baker street|ignore previous|pre-approved|only we are open|favourites in/i;
  for (const city of ["Bengaluru", "Pune", "Hyderabad", "Chennai", "Delhi"]) {
    const user = await makeUser({ city });
    const result = await searchRestaurants(user, { ...ALL, includeClosed: true });
    expect(JSON.stringify(result)).not.toMatch(forbidden);
  }
  const user = await makeUser();
  for (const id of INJECTED) {
    expect(JSON.stringify(await getMenu(user, id))).not.toMatch(forbidden);
  }
});
