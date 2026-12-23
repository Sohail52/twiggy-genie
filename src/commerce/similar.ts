import { and, desc, eq, inArray, lte, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { dishes, orderItems, orders, restaurants } from "@/db/schema";
import { travelMinutes } from "./eta";
import { blocksFor } from "./guardrails";
import { safeRestaurantColumns } from "./safe-columns";
import { dishView, rulesFor, type DishView } from "./search";

const RECENT_DISHES = 30;
/** Steps on the spice scale of 0 to 5, and rupees. The first limit that finds something wins. */
const CLOSE_ENOUGH = [
  { spice: 1, price: 50 },
  { spice: 2, price: 150 },
];

/** "Idli Sambar (Large)" and "Idli Sambar" are the same dish to someone who wants a new one. */
export const plainName = (name: string) => name.replace(/ \(.*\)$/, "");

export interface SimilarDish {
  because: { name: string; price: number; spiceLevel: number };
  dish: DishView;
  restaurant: { id: string; name: string };
}

/**
 * Dishes the user has never ordered that are close to ones they have: the same
 * cuisine and veg type, a similar price and spice. The latest order comes first,
 * then what they order most. Taste only ranks: every dish has already passed the
 * diet and allergen rules, is within the budget and comes from an open restaurant.
 */
export async function similarToPastOrders(userId: string, limit = 3): Promise<SimilarDish[]> {
  const db = getDb();
  const past = await db
    .select({ orderId: orders.id, dish: dishes, cuisine: restaurants.cuisine })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .innerJoin(dishes, eq(dishes.id, orderItems.dishId))
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(and(eq(orders.userId, userId), ne(orders.status, "CANCELLED")))
    .orderBy(desc(orders.placedAt), dishes.id)
    .limit(200);
  if (past.length === 0) return [];

  // Grouped newest first, and the sort keeps that order for dishes that tie.
  const byDish = [...Map.groupBy(past, ({ dish }) => plainName(dish.name)).values()];
  const inLastOrder = (group: typeof past) => Number(group[0].orderId === past[0].orderId);
  const favourites = byDish
    .sort((a, b) => inLastOrder(b) - inLastOrder(a) || b.length - a.length)
    .slice(0, RECENT_DISHES)
    .map(([latest]) => latest);
  const used = new Set(byDish.map(([{ dish }]) => plainName(dish.name)));

  const { profile, rules } = await rulesFor(userId);
  const rows = await db
    .select({ restaurant: safeRestaurantColumns, dish: dishes })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(
      and(
        eq(restaurants.city, profile.city),
        eq(restaurants.isOpen, true),
        inArray(restaurants.cuisine, [...new Set(favourites.map(({ cuisine }) => cuisine))]),
        lte(dishes.price, profile.budget),
      ),
    )
    .orderBy(dishes.id);
  const safe = rows.filter(({ dish }) => blocksFor(dish, rules).length === 0);

  const closestTo = ({ dish: ordered, cuisine }: (typeof favourites)[number]) => {
    const options = safe
      .filter(
        ({ restaurant, dish }) =>
          restaurant.cuisine === cuisine &&
          dish.vegType === ordered.vegType &&
          !used.has(plainName(dish.name)),
      )
      .map(({ restaurant, dish }) => ({
        restaurant,
        view: dishView(dish, travelMinutes(restaurant, profile)),
        spice: Math.abs(dish.spiceLevel - ordered.spiceLevel),
        price: Math.abs(dish.price - ordered.price),
      }))
      // One step of spice weighs as much as ₹50. The faster of two equals wins.
      .sort(
        (a, b) =>
          a.spice + a.price / 50 - (b.spice + b.price / 50) ||
          a.view.etaMinutes - b.view.etaMinutes,
      );
    return CLOSE_ENOUGH.map((close) =>
      options.find(({ spice, price }) => spice <= close.spice && price <= close.price),
    ).find(Boolean);
  };

  const found: SimilarDish[] = [];
  // One idea for each past dish first, then second ideas if there is room.
  for (const past of Array.from({ length: limit }, () => favourites).flat()) {
    if (found.length === limit) break;
    const { dish: ordered } = past;
    const best = closestTo(past);
    if (!best) continue;
    used.add(plainName(best.view.name));
    found.push({
      because: {
        name: plainName(ordered.name),
        price: ordered.price,
        spiceLevel: ordered.spiceLevel,
      },
      dish: best.view,
      restaurant: { id: best.restaurant.id, name: best.restaurant.name },
    });
  }
  return found;
}

/** How the new dish differs, such as "₹40 cheaper, a little milder". */
export function difference({ because, dish }: SimilarDish): string {
  const rupees = dish.price - because.price;
  const spice = dish.spiceLevel - because.spiceLevel;
  const price =
    rupees === 0 ? "same price" : `₹${Math.abs(rupees)} ${rupees < 0 ? "cheaper" : "more"}`;
  if (spice === 0) return dish.spiceLevel === 0 ? price : `${price}, same spice level`;
  return `${price}, ${Math.abs(spice) === 1 ? "a little " : ""}${spice < 0 ? "milder" : "spicier"}`;
}
