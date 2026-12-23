import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { updateProfile } from "@/commerce/accounts";
import { addToCart } from "@/commerce/cart";
import { cancelOrder, placeOrder, previewOrder } from "@/commerce/orders";
import { difference, plainName, similarToPastOrders } from "@/commerce/similar";
import { restaurants } from "@/db/schema";
import { instructionsFor } from "@/genie/instructions";
import { findDishes, makeUser } from "./helpers";

async function order(userId: string, dishId: string) {
  await addToCart(userId, { dishId });
  const result = await placeOrder(userId, (await previewOrder(userId)).confirmationId);
  if (result.status !== "placed") throw new Error("not placed");
  return result.order.id;
}

/** An open Bengaluru dish with this name that a vegetarian may eat. */
async function dishNamed(name: string) {
  const rows = await findDishes(eq(restaurants.city, "Bengaluru"), eq(restaurants.isOpen, true));
  return rows.find(({ dish }) => plainName(dish.name) === name)!;
}

describe("similarToPastOrders", () => {
  it("has nothing to go by for a new user, and Genie is told so", async () => {
    const user = await makeUser();
    expect(await similarToPastOrders(user)).toEqual([]);
    expect((await instructionsFor(user, false, "English")).text).toContain("none, no past orders");
  });

  it("finds a new dish of the same cuisine and type, close in price and spice", async () => {
    const user = await makeUser({ diet: "veg" });
    const { dish: ordered, restaurant } = await dishNamed("Mysore Masala Dosa");
    await order(user, ordered.id);
    const found = await similarToPastOrders(user);
    expect(new Set(found.map(({ dish }) => plainName(dish.name))).size).toBe(found.length);
    expect(new Set(found.map(({ because }) => because.name)).size).toBe(1);
    const [first] = found;
    expect(first.because.name).toBe("Mysore Masala Dosa");
    expect(plainName(first.dish.name)).not.toBe("Mysore Masala Dosa");
    expect(first.dish.vegType).toBe(ordered.vegType);
    expect(Math.abs(first.dish.price - ordered.price)).toBeLessThanOrEqual(150);
    expect(Math.abs(first.dish.spiceLevel - ordered.spiceLevel)).toBeLessThanOrEqual(2);
    const [match] = await findDishes(eq(restaurants.id, first.restaurant.id));
    expect(match.restaurant).toMatchObject({
      cuisine: restaurant.cuisine,
      city: "Bengaluru",
      isOpen: true,
    });
    expect((await instructionsFor(user, false, "English")).text).toContain(`(${first.dish.id})`);
  });

  it("puts the latest order first, never repeats a dish and forgets cancelled orders", async () => {
    const user = await makeUser();
    const cancelled = await dishNamed("Gulab Jamun");
    for (const name of ["Masala Dosa", "Masala Dosa", "Butter Chicken"]) {
      await order(user, (await dishNamed(name)).dish.id);
    }
    await cancelOrder(user, await order(user, cancelled.dish.id));
    const found = await similarToPastOrders(user);
    expect(found.map(({ because }) => because.name).slice(0, 2)).toEqual([
      "Butter Chicken",
      "Masala Dosa",
    ]);
    expect(found.map(({ because }) => because.name)).not.toContain("Gulab Jamun");
    for (const { dish } of found) {
      expect(["Masala Dosa", "Butter Chicken"]).not.toContain(plainName(dish.name));
    }
  });

  it("keeps to the profile as it is now, not as it was when the order was made", async () => {
    const user = await makeUser();
    for (const name of ["Masala Dosa", "Kadai Paneer", "Butter Chicken"]) {
      await order(user, (await dishNamed(name)).dish.id);
    }
    await updateProfile(user, {
      name: "Test",
      addressLine: "1 Test Street",
      city: "Bengaluru",
      area: "City centre",
      diet: "jain",
      allergens: ["dairy"],
      budget: 300,
    });
    for (const { dish } of await similarToPastOrders(user)) {
      expect(dish).toMatchObject({ vegType: "veg", jainFriendly: true });
      expect(dish.allergens).not.toContain("dairy");
      expect(dish.price).toBeLessThanOrEqual(300);
    }
  });

  it("says how the dish differs", () => {
    const say = (price: number, spiceLevel: number, from = 3) =>
      difference({
        because: { name: "A", price: 300, spiceLevel: from },
        dish: { price, spiceLevel },
      } as Parameters<typeof difference>[0]);
    expect(say(300, 2)).toBe("same price, a little milder");
    expect(say(260, 5)).toBe("₹40 cheaper, spicier");
    expect(say(350, 3)).toBe("₹50 more, same spice level");
    expect(say(350, 0, 0)).toBe("₹50 more");
  });
});
