import { describe, expect, it } from "vitest";
import { parseAllergens } from "@/commerce/allergens";
import { distanceKm, etaMinutes, travelMinutes } from "@/commerce/eta";
import { blocksFor, type DishFacts } from "@/commerce/guardrails";
import { parseCity, resolveAddress } from "@/commerce/locations";
import { hashPassword, verifyPassword } from "@/commerce/passwords";
import { stepsReached, timeline } from "@/commerce/simulator";
import { ALLERGENS, type Diet } from "@/commerce/types";

const dish = (facts: Partial<DishFacts>): DishFacts => ({
  name: "Dish",
  vegType: "veg",
  jainFriendly: false,
  allergens: [],
  ...facts,
});

describe("diet", () => {
  const plates = {
    jainVeg: dish({ jainFriendly: true }),
    veg: dish({}),
    egg: dish({ vegType: "egg" }),
    nonveg: dish({ vegType: "nonveg" }),
    // Not in the data, but a bad row must not reach a Jain user.
    mislabelled: dish({ vegType: "nonveg", jainFriendly: true }),
  };
  const allowed: Record<Diet, (keyof typeof plates)[]> = {
    jain: ["jainVeg"],
    veg: ["jainVeg", "veg"],
    eggetarian: ["jainVeg", "veg", "egg"],
    nonveg: ["jainVeg", "veg", "egg", "nonveg", "mislabelled"],
  };
  it.each(Object.entries(allowed))("%s allows only %j", (diet, expected) => {
    const actual = Object.entries(plates)
      .filter(([, plate]) => blocksFor(plate, { diet: diet as Diet, allergens: [] }).length === 0)
      .map(([name]) => name);
    expect(actual).toEqual(expected);
  });
});

describe("allergens", () => {
  it.each(ALLERGENS)("blocks %s only for someone who avoids it", (allergen) => {
    const plate = dish({ allergens: [allergen] });
    expect(blocksFor(plate, { diet: "nonveg", allergens: [allergen] })[0].code).toBe(
      "ALLERGEN_BLOCKED",
    );
    const others = ALLERGENS.filter((other) => other !== allergen);
    expect(blocksFor(plate, { diet: "nonveg", allergens: others })).toEqual([]);
  });

  it("reports an allergen and a diet problem together", () => {
    const plate = dish({ vegType: "egg", allergens: ["egg"] });
    const codes = blocksFor(plate, { diet: "veg", allergens: ["egg"] }).map((b) => b.code);
    expect(codes).toEqual(["ALLERGEN_BLOCKED", "DIET_BLOCKED"]);
  });

  it("understands everyday words", () => {
    expect(parseAllergens(["Peanuts", "milk", "Tree nuts", "eggs"])).toEqual([
      "dairy",
      "egg",
      "peanut",
      "tree_nut",
    ]);
    expect(parseAllergens(["nuts"])).toEqual(["peanut", "tree_nut"]);
  });

  it.each(["sesame", "fish", "", "constructor"])("refuses the unknown word %j", (word) => {
    expect(() => parseAllergens([word])).toThrowError(/do not label/);
  });
});

describe("delivery time", () => {
  it("measures a known distance", () => {
    // Bengaluru to Chennai is about 290 km in a straight line.
    const km = distanceKm({ lat: 12.9716, lng: 77.5946 }, { lat: 13.0827, lng: 80.2707 });
    expect(km).toBeGreaterThan(285);
    expect(km).toBeLessThan(295);
  });

  it("rounds travel up and uses the slowest dish", () => {
    const start = { lat: 13, lng: 77 };
    expect(travelMinutes(start, start)).toBe(0);
    // One degree of latitude is 111.19 km, so 0.1 is 26.7 minutes at 25 km/h.
    expect(travelMinutes(start, { lat: 13.1, lng: 77 })).toBe(27);
    expect(etaMinutes([10, 30, 15], 12)).toBe(42);
  });
});

describe("places", () => {
  it("accepts other spellings of a city", () => {
    expect(parseCity(" bangalore ")).toBe("Bengaluru");
    expect(() => parseCity("Kolkata")).toThrowError(/not one of them/);
  });
  it("does not accept an area from another city", () => {
    expect(() => resolveAddress({ city: "Pune", area: "Bandra" })).toThrowError(/not an area/);
  });
});

describe("order simulator", () => {
  const order = { placedAt: new Date(0), prepMinutes: 20, travelMinutes: 10, speed: 5 };

  it("passes through every status in order and ends at the ETA", () => {
    const steps = timeline(order);
    expect(steps.map((step) => step.status)).toEqual([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ]);
    // 30 simulated minutes at 5x speed are 6 real minutes.
    expect(steps.at(-1)!.at.getTime()).toBe(6 * 60_000);
  });

  it("reports only the steps reached so far", () => {
    const at = (seconds: number) => stepsReached(order, new Date(seconds * 1000)).at(-1)!.status;
    expect([0, 23, 24, 60, 240, 359, 360].map(at)).toEqual([
      "PLACED",
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ]);
  });
});

it("hashes passwords with a new salt each time", async () => {
  const [one, two] = await Promise.all([hashPassword("secret123"), hashPassword("secret123")]);
  expect(one).not.toBe(two);
  expect(await verifyPassword("secret123", one)).toBe(true);
  expect(await verifyPassword("secret124", one)).toBe(false);
});
