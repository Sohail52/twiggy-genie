import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb, type Tx } from "@/db";
import { confirmations, orderEvents, orderItems, orders, restaurants } from "@/db/schema";
import { lockCart, readCart, resetCart, type CartView } from "./cart";
import { CONFIRMATION_TTL_MINUTES, simulatorSpeed } from "./config";
import { CommerceError } from "./errors";
import { stepsReached, timeline, type Timeline } from "./simulator";
import type { OrderStatus } from "./types";

type OrderRow = typeof orders.$inferSelect;

/** Everything the user is agreeing to. If any of it moves, the hash changes. */
function contentHash(cart: CartView): string {
  const content = {
    version: cart.version,
    restaurant: cart.restaurant?.id,
    items: cart.items.map((item) => [item.dishId, item.quantity, item.unitPrice]),
    total: cart.total,
    address: cart.address,
  };
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

function assertOrderable(cart: CartView): void {
  if (cart.items.length === 0) throw new CommerceError("CART_EMPTY", "Your cart is empty.");
  if (cart.problems.length > 0) {
    const [first] = cart.problems;
    throw new CommerceError(first.code, cart.problems.map((p) => p.message).join(" "), {
      problems: cart.problems,
    });
  }
}

async function issueConfirmation(tx: Tx, userId: string, step: 1 | 2, hash: string) {
  const id = `cnf_${randomBytes(18).toString("base64url")}`;
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MINUTES * 60_000);
  await tx.insert(confirmations).values({ id, userId, step, contentHash: hash, expiresAt });
  return { confirmationId: id, expiresAt };
}

/** Checks the whole order and returns the id that place_order requires. */
export async function previewOrder(userId: string) {
  return getDb().transaction(async (tx) => {
    await lockCart(tx, userId);
    const cart = await readCart(tx, userId);
    assertOrderable(cart);
    const confirmation = await issueConfirmation(tx, userId, 1, contentHash(cart));
    return {
      ...confirmation,
      cart,
      needsSecondConfirmation: cart.secondConfirmationReasons.length > 0,
    };
  });
}

export const placeOrderInput = z.object({ confirmationId: z.string().min(1).max(100) });

export type PlaceOrderResult =
  | { status: "placed"; order: OrderView }
  | {
      status: "reconfirm_required";
      confirmationId: string;
      expiresAt: Date;
      reasons: string[];
      cart: CartView;
    };

/**
 * Places the order that a confirmation id stands for.
 *
 * The cart lock comes first, so two calls with one id run one after the other
 * and the second sees it as used. Everything is then checked again, because a
 * restaurant may have closed or a price changed since the preview. A large
 * order uses up its first id and gets a second one instead of an order.
 */
export async function placeOrder(
  userId: string,
  confirmationId: string,
): Promise<PlaceOrderResult> {
  return getDb().transaction(async (tx) => {
    await lockCart(tx, userId);

    const [confirmation] = await tx
      .select()
      .from(confirmations)
      .where(and(eq(confirmations.id, confirmationId), eq(confirmations.userId, userId)));
    if (!confirmation) {
      throw new CommerceError(
        "CONFIRMATION_INVALID",
        "This confirmation id is not valid. Preview the order to get one.",
      );
    }
    if (confirmation.usedAt) {
      throw new CommerceError(
        "CONFIRMATION_USED",
        "This confirmation id has already been used. Preview the order again.",
      );
    }
    if (confirmation.expiresAt <= new Date()) {
      throw new CommerceError(
        "CONFIRMATION_EXPIRED",
        "This confirmation has expired. Preview the order again.",
      );
    }

    const cart = await readCart(tx, userId);
    const hash = contentHash(cart);
    if (hash !== confirmation.contentHash) {
      throw new CommerceError(
        "CART_CHANGED",
        "The cart, a price or the address changed after the preview. Preview the order again.",
      );
    }
    assertOrderable(cart);

    await tx
      .update(confirmations)
      .set({ usedAt: new Date() })
      .where(eq(confirmations.id, confirmation.id));

    if (cart.secondConfirmationReasons.length > 0 && confirmation.step === 1) {
      const second = await issueConfirmation(tx, userId, 2, hash);
      return {
        status: "reconfirm_required" as const,
        ...second,
        reasons: cart.secondConfirmationReasons,
        cart,
      };
    }

    const [order] = await tx
      .insert(orders)
      .values({
        userId,
        confirmationId: confirmation.id,
        restaurantId: cart.restaurant!.id,
        status: "PLACED",
        total: cart.total,
        snapshot: {
          restaurantName: cart.restaurant!.name,
          address: cart.address,
          prepMinutes: cart.prepMinutes,
          travelMinutes: cart.travelMinutes,
        },
        simSpeed: simulatorSpeed(),
        placedAt: new Date(),
      })
      .returning();
    await tx.insert(orderItems).values(
      cart.items.map((item) => ({
        orderId: order.id,
        dishId: item.dishId,
        name: item.name,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
      })),
    );
    await tx
      .insert(orderEvents)
      .values({ orderId: order.id, status: "PLACED", at: order.placedAt });
    await resetCart(tx, userId);
    return { status: "placed" as const, order: await orderView(tx, order) };
  });
}

function orderTimeline(order: OrderRow): Timeline {
  return {
    placedAt: order.placedAt,
    prepMinutes: order.snapshot.prepMinutes,
    travelMinutes: order.snapshot.travelMinutes,
    speed: order.simSpeed,
  };
}

const FINISHED: readonly OrderStatus[] = ["DELIVERED", "CANCELLED"];

/**
 * Records every status the simulator has reached since the last look. The row
 * must be locked by the caller. Unique (order, status) events make it safe to
 * repeat.
 */
async function advance(tx: Tx, order: OrderRow): Promise<OrderRow> {
  if (FINISHED.includes(order.status)) return order;
  const reached = stepsReached(orderTimeline(order), new Date());
  const latest = reached.at(-1)?.status ?? order.status;
  if (latest === order.status) return order;
  await tx
    .insert(orderEvents)
    .values(reached.map((step) => ({ orderId: order.id, ...step })))
    .onConflictDoNothing();
  const [updated] = await tx
    .update(orders)
    .set({ status: latest })
    .where(eq(orders.id, order.id))
    .returning();
  return updated;
}

async function orderView(tx: Tx, order: OrderRow) {
  const items = await tx
    .select({
      dishId: orderItems.dishId,
      name: orderItems.name,
      unitPrice: orderItems.unitPrice,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id))
    .orderBy(orderItems.dishId);
  const history = await tx
    .select({ status: orderEvents.status, at: orderEvents.at })
    .from(orderEvents)
    .where(eq(orderEvents.orderId, order.id))
    .orderBy(orderEvents.at, orderEvents.id);
  const steps = timeline(orderTimeline(order));
  return {
    id: order.id,
    status: order.status,
    restaurant: { id: order.restaurantId, name: order.snapshot.restaurantName },
    items,
    total: order.total,
    address: order.snapshot.address,
    placedAt: order.placedAt,
    etaMinutes: order.snapshot.prepMinutes + order.snapshot.travelMinutes,
    /** Real clock time, after the simulator's speed-up. */
    expectedDeliveryAt: order.status === "CANCELLED" ? null : steps.at(-1)!.at,
    /** When the next status is due. Null once the order is finished. */
    nextStepAt: FINISHED.includes(order.status)
      ? null
      : (steps[steps.findIndex((step) => step.status === order.status) + 1]?.at ?? null),
    canCancel: CANCELLABLE.includes(order.status),
    history,
  };
}
export type OrderView = Awaited<ReturnType<typeof orderView>>;

const CANCELLABLE: readonly OrderStatus[] = ["PLACED", "ACCEPTED"];

const isUuid = (value: string) => z.uuid().safeParse(value).success;

/** Locks one order of this user. Another user's order looks like no order. */
async function lockOrder(tx: Tx, userId: string, orderId?: string): Promise<OrderRow> {
  const notFound = new CommerceError("NOT_FOUND", "Order not found.");
  if (orderId !== undefined && !isUuid(orderId)) throw notFound;
  const [order] = await tx
    .select()
    .from(orders)
    .where(and(eq(orders.userId, userId), orderId ? eq(orders.id, orderId) : undefined))
    .orderBy(desc(orders.placedAt))
    .limit(1)
    .for("update");
  if (!order) throw notFound;
  return order;
}

/** Current status of an order, or of the latest one when no id is given. */
export async function trackOrder(userId: string, orderId?: string): Promise<OrderView> {
  return getDb().transaction(async (tx) => {
    const order = await advance(tx, await lockOrder(tx, userId, orderId));
    return orderView(tx, order);
  });
}

export async function cancelOrder(userId: string, orderId: string): Promise<OrderView> {
  const result = await getDb().transaction(async (tx) => {
    const order = await advance(tx, await lockOrder(tx, userId, orderId));
    if (!CANCELLABLE.includes(order.status)) return { refused: order.status };
    await tx.insert(orderEvents).values({ orderId: order.id, status: "CANCELLED", at: new Date() });
    const [cancelled] = await tx
      .update(orders)
      .set({ status: "CANCELLED" })
      .where(eq(orders.id, order.id))
      .returning();
    return { order: await orderView(tx, cancelled) };
  });
  // Thrown outside the transaction so that the status it caught up on is kept.
  if (!result.order) {
    throw new CommerceError(
      "NOT_CANCELLABLE",
      result.refused === "CANCELLED"
        ? "This order is already cancelled."
        : "The kitchen has started on this order, so it can no longer be cancelled.",
      { status: result.refused },
    );
  }
  return result.order;
}

export async function listOrders(userId: string): Promise<OrderView[]> {
  return getDb().transaction(async (tx) => {
    const recent = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.placedAt))
      .limit(20);
    if (recent.length === 0) return [];
    const rows = await tx
      .select()
      .from(orders)
      .where(
        inArray(
          orders.id,
          recent.map((order) => order.id),
        ),
      )
      .orderBy(desc(orders.placedAt))
      .for("update");
    const views: OrderView[] = [];
    for (const row of rows) views.push(await orderView(tx, await advance(tx, row)));
    return views;
  });
}

/**
 * The baskets this user has ordered most, best first. This is what "my usual"
 * means. Cancelled orders do not count.
 */
export async function usualOrders(userId: string) {
  const rows = await getDb()
    .select({
      orderId: orders.id,
      restaurant: restaurants.name,
      city: restaurants.city,
      dishId: orderItems.dishId,
      name: orderItems.name,
      quantity: orderItems.quantity,
    })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(and(eq(orders.userId, userId), ne(orders.status, "CANCELLED")))
    .orderBy(desc(orders.placedAt), orderItems.dishId)
    .limit(200);

  const byOrder = Map.groupBy(rows, (row) => row.orderId);
  const byBasket = Map.groupBy(byOrder.values(), (items) =>
    items.map((item) => `${item.dishId}x${item.quantity}`).join(),
  );
  // Newest first already, and the sort keeps that order for baskets that tie.
  return [...byBasket.values()]
    .sort((a, b) => b.length - a.length)
    .slice(0, 3)
    .map((sameOrders) => ({
      times: sameOrders.length,
      restaurant: sameOrders[0][0].restaurant,
      city: sameOrders[0][0].city,
      items: sameOrders[0].map(({ dishId, name, quantity }) => ({ dishId, name, quantity })),
    }));
}
export type UsualOrder = Awaited<ReturnType<typeof usualOrders>>[number];
