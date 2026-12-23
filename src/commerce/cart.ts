import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type Tx } from "@/db";
import { cartItems, carts, dishes, profiles, restaurants } from "@/db/schema";
import { parseAllergens } from "./allergens";
import { HIGH_VALUE_LIMIT, MAX_QUANTITY_PER_DISH } from "./config";
import { CommerceError, type ErrorCode } from "./errors";
import { etaMinutes, travelMinutes } from "./eta";
import { blocksFor } from "./guardrails";
import { safeRestaurantColumns } from "./safe-columns";
import type { Address } from "./types";

export const addItemInput = z.object({
  dishId: z.string().max(20),
  quantity: z.number().int().min(0).default(1),
  /** "add" raises the quantity. "set" makes it exact, and 0 removes the dish. */
  mode: z.enum(["add", "set"]).default("add"),
  /** Swaps this dish out in the same step, so a failed swap changes nothing. */
  replacesDishId: z.string().max(20).optional(),
  /** Empties the cart first, in the same step, to switch restaurant. */
  startNewCart: z.boolean().default(false),
  /** A spending limit the user stated for this order, such as "under 300". */
  maxTotal: z.number().int().positive().optional(),
  /** Allergens the user stated in a chat. They are only ever added. */
  extraAllergens: z.array(z.string().max(40)).max(20).optional(),
});
export type AddItemInput = z.input<typeof addItemInput>;

export const cartSettingsInput = z.object({
  extraAllergens: z.array(z.string().max(40)).max(20).optional(),
  maxTotal: z.number().int().positive().nullable().optional(),
});

/** Something that stops this cart from being ordered. */
export interface Problem {
  code: ErrorCode;
  message: string;
  dishId?: string;
}

/**
 * Takes the lock on a user's cart. Every change to a cart or its order goes
 * through here first, so two requests for one user can never interleave.
 */
export async function lockCart(tx: Tx, userId: string) {
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
  if (!cart) throw new CommerceError("NOT_FOUND", "Cart not found.");
  return cart;
}

/** Reads the cart with current prices and re-checks every rule. */
export async function readCart(tx: Tx, userId: string) {
  const [row] = await tx
    .select({ cart: carts, profile: profiles })
    .from(carts)
    .innerJoin(profiles, eq(profiles.userId, carts.userId))
    .where(eq(carts.userId, userId));
  if (!row) throw new CommerceError("NOT_FOUND", "Cart not found.");
  const { cart, profile } = row;

  const lines = await tx
    .select({ quantity: cartItems.quantity, dish: dishes })
    .from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .where(eq(cartItems.userId, userId))
    .orderBy(cartItems.addedAt, cartItems.dishId);

  const [restaurant] = cart.restaurantId
    ? await tx
        .select({
          id: restaurants.id,
          name: restaurants.name,
          city: restaurants.city,
          lat: restaurants.lat,
          lng: restaurants.lng,
          isOpen: restaurants.isOpen,
        })
        .from(restaurants)
        .where(eq(restaurants.id, cart.restaurantId))
    : [];

  const items = lines.map(({ quantity, dish }) => ({
    dishId: dish.id,
    name: dish.name,
    quantity,
    unitPrice: dish.price,
    lineTotal: dish.price * quantity,
    vegType: dish.vegType,
    spiceLevel: dish.spiceLevel,
    allergens: dish.allergens,
  }));
  const total = items.reduce((sum, item) => sum + item.lineTotal, 0);

  const problems: Problem[] = [];
  if (restaurant && !restaurant.isOpen) {
    problems.push({
      code: "RESTAURANT_CLOSED",
      message: `${restaurant.name} is closed and cannot take orders.`,
    });
  }
  if (restaurant && restaurant.city !== profile.city) {
    problems.push({
      code: "OUT_OF_DELIVERY_AREA",
      message: `${restaurant.name} is in ${restaurant.city} and cannot deliver to ${profile.city}.`,
    });
  }
  const rules = {
    diet: profile.diet,
    allergens: [...profile.allergens, ...cart.extraAllergens],
  };
  for (const { dish } of lines) {
    for (const block of blocksFor(dish, rules)) problems.push({ ...block, dishId: dish.id });
  }
  if (cart.statedLimit !== null && total > cart.statedLimit) {
    problems.push({
      code: "STATED_LIMIT_EXCEEDED",
      message: `The total is ₹${total}, above the ₹${cart.statedLimit} limit you set for this order.`,
    });
  }

  // These do not stop the order, but it must be confirmed a second time.
  const secondConfirmationReasons: string[] = [];
  if (total > HIGH_VALUE_LIMIT) {
    secondConfirmationReasons.push(`The total of ₹${total} is above ₹${HIGH_VALUE_LIMIT}.`);
  }
  const { lowestLimit } = cart;
  if (lowestLimit !== null && total > lowestLimit) {
    secondConfirmationReasons.push(
      `The total of ₹${total} is above ₹${lowestLimit}, the limit first set for this order.`,
    );
  }
  if (total > profile.budget) {
    secondConfirmationReasons.push(
      `The total of ₹${total} is above your usual budget of ₹${profile.budget}.`,
    );
  }

  const prepMinutes = Math.max(0, ...lines.map(({ dish }) => dish.prepMinutes));
  const travel = restaurant ? travelMinutes(restaurant, profile) : 0;
  const address: Address = {
    line: profile.addressLine,
    area: profile.area,
    city: profile.city,
    lat: profile.lat,
    lng: profile.lng,
  };

  return {
    version: cart.version,
    restaurant: restaurant ? { id: restaurant.id, name: restaurant.name } : null,
    items,
    total,
    prepMinutes,
    travelMinutes: travel,
    etaMinutes: items.length > 0 ? etaMinutes([prepMinutes], travel) : null,
    address,
    extraAllergens: cart.extraAllergens,
    maxTotal: cart.statedLimit,
    budget: profile.budget,
    diet: profile.diet,
    profileAllergens: profile.allergens,
    problems,
    secondConfirmationReasons,
  };
}
export type CartView = Awaited<ReturnType<typeof readCart>>;

export async function viewCart(userId: string): Promise<CartView> {
  // One snapshot for all the reads, so a change midway cannot mix two carts.
  return getDb().transaction((tx) => readCart(tx, userId), {
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
}

async function removeDish(tx: Tx, userId: string, dishId: string): Promise<boolean> {
  const removed = await tx
    .delete(cartItems)
    .where(and(eq(cartItems.userId, userId), eq(cartItems.dishId, dishId)))
    .returning({ dishId: cartItems.dishId });
  return removed.length > 0;
}

/** Saves cart-level fields and moves the version on, voiding old previews. */
async function saveCart(
  tx: Tx,
  userId: string,
  changes: Partial<
    Pick<
      typeof carts.$inferInsert,
      "restaurantId" | "extraAllergens" | "statedLimit" | "lowestLimit"
    >
  >,
) {
  await tx
    .update(carts)
    .set({ ...changes, version: sql`${carts.version} + 1` })
    .where(eq(carts.userId, userId));
}

/** Adds, changes, removes or swaps one dish. Any refusal undoes all of it. */
export async function addToCart(userId: string, rawInput: AddItemInput): Promise<CartView> {
  const input = addItemInput.parse(rawInput);
  if (input.mode === "add" && input.quantity === 0) {
    throw new CommerceError("INVALID_INPUT", "Quantity must be at least 1.");
  }
  const newAllergens = parseAllergens(input.extraAllergens ?? []);

  return getDb().transaction(async (tx) => {
    const cart = await lockCart(tx, userId);

    if (input.startNewCart) {
      // This also takes out a dish that is being swapped.
      await tx.delete(cartItems).where(eq(cartItems.userId, userId));
    } else if (input.replacesDishId && !(await removeDish(tx, userId, input.replacesDishId))) {
      throw new CommerceError("NOT_FOUND", `${input.replacesDishId} is not in your cart.`);
    }

    const [target] = await tx
      .select({ dish: dishes, restaurant: safeRestaurantColumns })
      .from(dishes)
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
      .where(eq(dishes.id, input.dishId));
    if (!target) throw new CommerceError("NOT_FOUND", `There is no dish ${input.dishId}.`);
    const { dish, restaurant } = target;

    const others = await tx
      .select({ dishId: cartItems.dishId, quantity: cartItems.quantity })
      .from(cartItems)
      .where(eq(cartItems.userId, userId));
    const current = others.find((item) => item.dishId === dish.id)?.quantity ?? 0;
    const quantity = input.mode === "set" ? input.quantity : current + input.quantity;
    const extraAllergens = [...new Set([...cart.extraAllergens, ...newAllergens])].sort();

    let restaurantId = cart.restaurantId;
    if (quantity === 0) {
      // Removing is always allowed, whatever else is wrong with the cart.
      await removeDish(tx, userId, dish.id);
      if (others.every((item) => item.dishId === dish.id)) restaurantId = null;
    } else {
      if (!restaurant.isOpen) {
        throw new CommerceError(
          "RESTAURANT_CLOSED",
          `${restaurant.name} is closed and cannot take orders.`,
        );
      }
      const [profile] = await tx.select().from(profiles).where(eq(profiles.userId, userId));
      const blocks = blocksFor(dish, {
        diet: profile.diet,
        allergens: [...profile.allergens, ...extraAllergens],
      });
      if (blocks.length > 0) {
        throw new CommerceError(blocks[0].code, blocks.map((block) => block.message).join(" "), {
          dishId: dish.id,
          blocks,
        });
      }
      if (others.length > 0 && cart.restaurantId !== restaurant.id) {
        throw new CommerceError(
          "RESTAURANT_MISMATCH",
          "Your cart has dishes from another restaurant. Clear it first to order from " +
            `${restaurant.name}.`,
          { cartRestaurantId: cart.restaurantId, dishRestaurantId: restaurant.id },
        );
      }
      if (quantity > MAX_QUANTITY_PER_DISH) {
        throw new CommerceError(
          "QUANTITY_LIMIT",
          `You can order at most ${MAX_QUANTITY_PER_DISH} of one dish.`,
        );
      }
      restaurantId = restaurant.id;
      await tx
        .insert(cartItems)
        .values({ userId, dishId: dish.id, quantity })
        .onConflictDoUpdate({
          target: [cartItems.userId, cartItems.dishId],
          set: { quantity },
        });
    }

    const limits = [cart.lowestLimit, input.maxTotal].filter((limit) => limit != null);
    await saveCart(tx, userId, {
      restaurantId,
      extraAllergens,
      statedLimit: input.maxTotal ?? cart.statedLimit,
      lowestLimit: limits.length > 0 ? Math.min(...limits) : null,
    });
    return readCart(tx, userId);
  });
}

/**
 * Empties the cart. Allergens and the limit stated for this order stay, since
 * changing restaurant does not make someone less allergic.
 */
export async function clearCart(userId: string): Promise<CartView> {
  return getDb().transaction(async (tx) => {
    await lockCart(tx, userId);
    await tx.delete(cartItems).where(eq(cartItems.userId, userId));
    await saveCart(tx, userId, { restaurantId: null });
    return readCart(tx, userId);
  });
}

/**
 * Replaces the restrictions stated in a chat. Only the website offers this: an
 * AI assistant can add an allergen, but never remove one, and can raise a limit,
 * but not without a second question.
 */
export async function updateCartSettings(
  userId: string,
  input: z.infer<typeof cartSettingsInput>,
): Promise<CartView> {
  const extraAllergens = input.extraAllergens && parseAllergens(input.extraAllergens);
  return getDb().transaction(async (tx) => {
    await lockCart(tx, userId);
    await saveCart(tx, userId, {
      extraAllergens,
      statedLimit: input.maxTotal,
      lowestLimit: input.maxTotal,
    });
    return readCart(tx, userId);
  });
}

/**
 * Called inside the order transaction once the order exists. The limit was for
 * that order. The allergens stay, since eating does not cure an allergy.
 */
export async function resetCart(tx: Tx, userId: string): Promise<void> {
  await tx.delete(cartItems).where(eq(cartItems.userId, userId));
  await saveCart(tx, userId, { restaurantId: null, statedLimit: null, lowestLimit: null });
}
