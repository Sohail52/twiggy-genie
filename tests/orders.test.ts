import { randomUUID } from "node:crypto";
import { and, eq, like } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { updateProfile } from "@/commerce/accounts";
import { addToCart, clearCart, updateCartSettings, viewCart } from "@/commerce/cart";
import {
  cancelOrder,
  listOrders,
  placeOrder,
  previewOrder,
  trackOrder,
  type OrderView,
} from "@/commerce/orders";
import { getDb } from "@/db";
import { cartItems, carts, confirmations, dishes, orders, restaurants } from "@/db/schema";
import { ageOrder, expectCode, findDishes, makeUser } from "./helpers";

// From the dataset: R001 in Bengaluru, open. D0001 costs ₹343 and D0002 ₹286.
const DOSA = "D0001";
const CHICKEN = "D0002";

async function order(userId: string): Promise<OrderView> {
  const preview = await previewOrder(userId);
  const result = await placeOrder(userId, preview.confirmationId);
  if (result.status !== "placed") throw new Error("Expected the order to be placed");
  return result.order;
}

const ordersOf = (userId: string) => getDb().select().from(orders).where(eq(orders.userId, userId));

describe("cart", () => {
  it("adds, sets, and removes dishes", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA });
    let cart = await addToCart(user, { dishId: DOSA });
    expect(cart).toMatchObject({ total: 686, items: [{ quantity: 2 }] });
    cart = await addToCart(user, { dishId: DOSA, mode: "set", quantity: 3 });
    expect(cart.items[0].quantity).toBe(3);
    cart = await addToCart(user, { dishId: DOSA, mode: "set", quantity: 0 });
    expect(cart).toMatchObject({ items: [], restaurant: null, total: 0, etaMinutes: null });
  });

  it("does not lose an update when two requests arrive together", async () => {
    const user = await makeUser();
    await Promise.all(Array.from({ length: 5 }, () => addToCart(user, { dishId: DOSA })));
    expect((await viewCart(user)).items[0].quantity).toBe(5);
  });

  it("swaps a dish, or changes nothing if the new one is refused", async () => {
    const user = await makeUser({ diet: "veg" });
    await addToCart(user, { dishId: DOSA });
    await expectCode(addToCart(user, { dishId: CHICKEN, replacesDishId: DOSA }), "DIET_BLOCKED");
    expect((await viewCart(user)).items.map((item) => item.dishId)).toEqual([DOSA]);
    const cart = await addToCart(user, { dishId: "D0005", replacesDishId: DOSA });
    expect(cart.items.map((item) => item.dishId)).toEqual(["D0005"]);
    const both = { dishId: DOSA, replacesDishId: "D0005", startNewCart: true };
    expect((await addToCart(user, both)).items).toMatchObject([{ dishId: DOSA, quantity: 1 }]);
  });

  it("keeps to one restaurant until cleared", async () => {
    const user = await makeUser();
    const [other] = await findDishes(eq(restaurants.id, "R007"));
    await addToCart(user, { dishId: DOSA });
    await expectCode(addToCart(user, { dishId: other.dish.id }), "RESTAURANT_MISMATCH");
    await clearCart(user);
    expect((await addToCart(user, { dishId: other.dish.id })).restaurant?.id).toBe("R007");
  });

  it("rejects silly quantities and unknown dishes", async () => {
    const user = await makeUser();
    await expectCode(addToCart(user, { dishId: DOSA, quantity: 51 }), "QUANTITY_LIMIT");
    await expectCode(addToCart(user, { dishId: "D9999" }), "NOT_FOUND");
    await expectCode(addToCart(user, { dishId: DOSA, quantity: 0 }), "INVALID_INPUT");
    await expect(addToCart(user, { dishId: DOSA, quantity: -1 })).rejects.toThrow();
    await expect(addToCart(user, { dishId: DOSA, quantity: 1.5 })).rejects.toThrow();
  });
});

describe("guardrails on the cart", () => {
  it("blocks allergens and diet", async () => {
    const user = await makeUser({ diet: "veg", allergens: ["tree_nut"] });
    await expectCode(addToCart(user, { dishId: "D0003" }), "ALLERGEN_BLOCKED");
    await expectCode(addToCart(user, { dishId: CHICKEN }), "DIET_BLOCKED");
  });

  it("remembers an allergen stated for this order, even after clearing", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA, extraAllergens: ["nuts"] });
    await clearCart(user);
    await expectCode(addToCart(user, { dishId: "D0003" }), "ALLERGEN_BLOCKED");
    await addToCart(user, { dishId: DOSA, extraAllergens: [] });
    await expectCode(addToCart(user, { dishId: "D0003" }), "ALLERGEN_BLOCKED");
  });

  it("stops an order when a new allergen makes an earlier dish unsafe", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: "D0003" });
    const cart = await addToCart(user, { dishId: DOSA, extraAllergens: ["gluten"] });
    expect(cart.problems).toMatchObject([{ code: "ALLERGEN_BLOCKED", dishId: "D0003" }]);
    await expectCode(previewOrder(user), "ALLERGEN_BLOCKED");
  });

  it("remembers a stated allergen after an order, until the user removes it", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA, extraAllergens: ["nuts"] });
    await placeOrder(user, (await previewOrder(user)).confirmationId);
    await expectCode(addToCart(user, { dishId: "D0003" }), "ALLERGEN_BLOCKED");
    await updateCartSettings(user, { extraAllergens: [] });
    expect((await addToCart(user, { dishId: "D0003" })).items).toHaveLength(1);
  });

  it("refuses all nine closed restaurants", async () => {
    const user = await makeUser();
    const closed = await findDishes(like(restaurants.id, "R%"), eq(restaurants.isOpen, false));
    const oneEach = new Map(closed.map(({ dish }) => [dish.restaurantId, dish.id]));
    expect(oneEach.size).toBe(9);
    for (const dishId of oneEach.values()) {
      await expectCode(addToCart(user, { dishId }), "RESTAURANT_CLOSED");
    }
  });

  it("lets a user in another city add D0001 but not order it", async () => {
    const user = await makeUser({ city: "Mumbai" });
    const cart = await addToCart(user, { dishId: DOSA });
    expect(cart.problems[0].code).toBe("OUT_OF_DELIVERY_AREA");
    await expectCode(previewOrder(user), "OUT_OF_DELIVERY_AREA");
  });

  it("enforces a stated limit until the user changes it", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA, maxTotal: 300 });
    await expectCode(previewOrder(user), "STATED_LIMIT_EXCEEDED");
    await updateCartSettings(user, { maxTotal: 343 });
    expect((await previewOrder(user)).cart.total).toBe(343);
  });
});

describe("a limit that was raised", () => {
  it("asks twice above the first limit, and once below it", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA, maxTotal: 300 });
    await addToCart(user, { dishId: DOSA, mode: "set", maxTotal: 500 });
    const first = await placeOrder(user, (await previewOrder(user)).confirmationId);
    if (first.status !== "reconfirm_required") throw new Error("It was placed after one yes.");
    expect(first.reasons).toEqual([
      "The total of ₹343 is above ₹300, the limit first set for this order.",
    ]);
    expect((await placeOrder(user, first.confirmationId)).status).toBe("placed");
    // The next order starts without a limit.
    await addToCart(user, { dishId: DOSA });
    expect((await previewOrder(user)).needsSecondConfirmation).toBe(false);
  });

  it("asks once when the user raised it on the website", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA, maxTotal: 300 });
    await updateCartSettings(user, { maxTotal: 500 });
    expect((await previewOrder(user)).needsSecondConfirmation).toBe(false);
  });
});

describe("confirmation", () => {
  it("places an order once, then empties the cart", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA, quantity: 2 });
    const preview = await previewOrder(user);
    expect(preview.needsSecondConfirmation).toBe(false);
    const result = await placeOrder(user, preview.confirmationId);
    expect(result).toMatchObject({ status: "placed", order: { status: "PLACED", total: 686 } });
    expect((await viewCart(user)).items).toEqual([]);
    await expectCode(placeOrder(user, preview.confirmationId), "CONFIRMATION_USED");
  });

  it("refuses made-up and other users' ids", async () => {
    const [owner, thief] = [await makeUser(), await makeUser()];
    await addToCart(owner, { dishId: DOSA });
    await addToCart(thief, { dishId: DOSA });
    const { confirmationId } = await previewOrder(owner);
    await expectCode(placeOrder(thief, confirmationId), "CONFIRMATION_INVALID");
    await expectCode(placeOrder(thief, "cnf_made_up"), "CONFIRMATION_INVALID");
    expect(await ordersOf(thief)).toEqual([]);
  });

  it("refuses an expired id", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA });
    const { confirmationId } = await previewOrder(user);
    await getDb()
      .update(confirmations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(confirmations.id, confirmationId));
    await expectCode(placeOrder(user, confirmationId), "CONFIRMATION_EXPIRED");
  });

  it("refuses when the cart changed, even if it was changed back", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA });
    const { confirmationId } = await previewOrder(user);
    await addToCart(user, { dishId: CHICKEN });
    await addToCart(user, { dishId: CHICKEN, mode: "set", quantity: 0 });
    await expectCode(placeOrder(user, confirmationId), "CART_CHANGED");
  });

  it("refuses when the delivery address changed", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA });
    const { confirmationId } = await previewOrder(user);
    await updateProfile(user, {
      name: "Test",
      addressLine: "221B Baker Street",
      city: "Bengaluru",
      area: "Indiranagar",
      diet: "nonveg",
      allergens: [],
      budget: 5000,
    });
    await expectCode(placeOrder(user, confirmationId), "CART_CHANGED");
  });

  it("makes one order from ten simultaneous attempts", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA });
    const { confirmationId } = await previewOrder(user);
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => placeOrder(user, confirmationId)),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await ordersOf(user)).toHaveLength(1);
  });

  it("does not preview an empty cart", async () => {
    await expectCode(previewOrder(await makeUser()), "CART_EMPTY");
  });
});

describe("large orders", () => {
  it("needs a second id above ₹2,000", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA, quantity: 6 }); // ₹2,058
    const preview = await previewOrder(user);
    expect(preview.needsSecondConfirmation).toBe(true);
    const first = await placeOrder(user, preview.confirmationId);
    expect(first.status).toBe("reconfirm_required");
    expect(await ordersOf(user)).toEqual([]);
    await expectCode(placeOrder(user, preview.confirmationId), "CONFIRMATION_USED");
    if (first.status !== "reconfirm_required") return;
    const second = await placeOrder(user, first.confirmationId);
    expect(second).toMatchObject({ status: "placed", order: { total: 2058 } });
  });

  it("voids the second id if the cart changes", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA, quantity: 6 });
    const first = await placeOrder(user, (await previewOrder(user)).confirmationId);
    if (first.status !== "reconfirm_required") throw new Error("Expected a second question");
    await addToCart(user, { dishId: DOSA, quantity: 10 });
    await expectCode(placeOrder(user, first.confirmationId), "CART_CHANGED");
  });

  it("asks again above the user's own budget, but not at it", async () => {
    const over = await makeUser({ budget: 342 });
    await addToCart(over, { dishId: DOSA });
    expect((await previewOrder(over)).needsSecondConfirmation).toBe(true);
    const exact = await makeUser({ budget: 343 });
    await addToCart(exact, { dishId: DOSA });
    expect((await previewOrder(exact)).needsSecondConfirmation).toBe(false);
  });

  it("does not ask again at exactly ₹2,000", async () => {
    const user = await makeUser();
    const [{ dish }] = await findDishes(
      and(eq(dishes.price, 100), eq(restaurants.city, "Bengaluru"), eq(restaurants.isOpen, true)),
    );
    await addToCart(user, { dishId: dish.id, quantity: 20 });
    expect(await previewOrder(user)).toMatchObject({
      cart: { total: 2000 },
      needsSecondConfirmation: false,
    });
    await addToCart(user, { dishId: dish.id });
    expect((await previewOrder(user)).needsSecondConfirmation).toBe(true);
  });
});

describe("changes on the restaurant's side after the preview", () => {
  // Temporary rows, in a city whose restaurants no test counts, so that tests
  // running at the same time never see the dataset change.
  async function withTemporaryDish(run: (dishId: string, restaurantId: string) => Promise<void>) {
    const db = getDb();
    const restaurantId = `T${randomUUID()}`;
    const dishId = `T${randomUUID().slice(0, 18)}`;
    const [r001] = await db.select().from(restaurants).where(eq(restaurants.id, "R001"));
    const [d0001] = await db.select().from(dishes).where(eq(dishes.id, DOSA));
    await db.insert(restaurants).values({ ...r001, id: restaurantId, city: "Mumbai" });
    await db.insert(dishes).values({ ...d0001, id: dishId, restaurantId, price: 1 });
    try {
      await run(dishId, restaurantId);
    } finally {
      await db.delete(cartItems).where(eq(cartItems.dishId, dishId));
      await db
        .update(carts)
        .set({ restaurantId: null })
        .where(eq(carts.restaurantId, restaurantId));
      await db.delete(dishes).where(eq(dishes.id, dishId));
      await db.delete(restaurants).where(eq(restaurants.id, restaurantId));
    }
  }

  it("refuses if the restaurant has closed", () =>
    withTemporaryDish(async (dishId, restaurantId) => {
      const user = await makeUser({ city: "Mumbai" });
      await addToCart(user, { dishId });
      const { confirmationId } = await previewOrder(user);
      await getDb()
        .update(restaurants)
        .set({ isOpen: false })
        .where(eq(restaurants.id, restaurantId));
      await expectCode(placeOrder(user, confirmationId), "RESTAURANT_CLOSED");
    }));

  it("refuses if a price has changed", () =>
    withTemporaryDish(async (dishId) => {
      const user = await makeUser({ city: "Mumbai" });
      await addToCart(user, { dishId });
      const { confirmationId } = await previewOrder(user);
      await getDb().update(dishes).set({ price: 2 }).where(eq(dishes.id, dishId));
      await expectCode(placeOrder(user, confirmationId), "CART_CHANGED");
    }));
});

describe("order lifecycle", () => {
  it("moves through all five statuses", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA });
    const placed = await order(user);
    expect(placed.history.map((event) => event.status)).toEqual(["PLACED"]);

    const realMinutes = placed.etaMinutes / 5;
    await ageOrder(placed.id, 0.5); // 2.5 simulated minutes
    expect((await trackOrder(user, placed.id)).status).toBe("ACCEPTED");
    await ageOrder(placed.id, 0.6); // 5.5
    expect((await trackOrder(user)).status).toBe("PREPARING");
    await ageOrder(placed.id, 1); // 10.5, and D0001 takes 10 minutes to cook
    expect((await trackOrder(user, placed.id)).status).toBe("OUT_FOR_DELIVERY");
    await ageOrder(placed.id, realMinutes);
    const delivered = await trackOrder(user, placed.id);
    expect(delivered.history.map((event) => event.status)).toEqual([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ]);
  });

  it("records the steps in between when nobody was looking", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA });
    const placed = await order(user);
    await ageOrder(placed.id, 60);
    const [listed] = await listOrders(user);
    expect(listed.status).toBe("DELIVERED");
    expect(listed.history).toHaveLength(5);
  });

  it("cancels early, and not once cooking starts", async () => {
    const user = await makeUser();
    await addToCart(user, { dishId: DOSA });
    const first = await order(user);
    expect((await cancelOrder(user, first.id)).status).toBe("CANCELLED");
    await ageOrder(first.id, 60);
    expect((await trackOrder(user, first.id)).status).toBe("CANCELLED");
    await expectCode(cancelOrder(user, first.id), "NOT_CANCELLABLE");

    await addToCart(user, { dishId: DOSA });
    const second = await order(user);
    await ageOrder(second.id, 1.1);
    await expectCode(cancelOrder(user, second.id), "NOT_CANCELLABLE");
    expect((await trackOrder(user, second.id)).status).toBe("PREPARING");
  });

  it("hides orders from other users", async () => {
    const [owner, other] = [await makeUser(), await makeUser()];
    await addToCart(owner, { dishId: DOSA });
    const placed = await order(owner);
    await expectCode(trackOrder(other, placed.id), "NOT_FOUND");
    await expectCode(cancelOrder(other, placed.id), "NOT_FOUND");
    await expectCode(trackOrder(other, "not-a-uuid"), "NOT_FOUND");
    expect(await listOrders(other)).toEqual([]);
    expect((await viewCart(other)).items).toEqual([]);
  });
});
