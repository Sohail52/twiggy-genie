import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { Allergen, Diet, OrderStatus, VegType } from "@/commerce/types";
import type { OrderSnapshot } from "@/commerce/types";
import type { GenieMessage, PreviewCard } from "@/genie/types";

const time = (name: string) => timestamp(name, { withTimezone: true });

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Null for users created by the eval endpoint: they can never log in.
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  isEval: boolean("is_eval").notNull().default(false),
  createdAt: time("created_at").notNull().defaultNow(),
});

export const profiles = pgTable(
  "profiles",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    addressLine: text("address_line").notNull(),
    area: text("area").notNull(),
    city: text("city").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    diet: text("diet").$type<Diet>().notNull(),
    allergens: text("allergens").array().$type<Allergen[]>().notNull(),
    budget: integer("budget").notNull(),
  },
  (t) => [
    check("profiles_diet", sql`${t.diet} in ('veg','jain','eggetarian','nonveg')`),
    check("profiles_budget", sql`${t.budget} > 0`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    // SHA-256 of the cookie value, so a leaked table cannot be used to log in.
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: time("expires_at").notNull(),
  },
  (t) => [index("sessions_user").on(t.userId)],
);

/** Bearer tokens for MCP clients. Like sessions, only a hash is stored. */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    name: text("name").notNull(),
    // Genie's own token for one chat turn. Not shown to the user.
    internal: boolean("internal").notNull().default(false),
    createdAt: time("created_at").notNull().defaultNow(),
    expiresAt: time("expires_at").notNull(),
  },
  (t) => [index("api_tokens_user").on(t.userId)],
);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: time("reset_at").notNull(),
});

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    // Untrusted: some rows contain prompt injections. Nothing outside the seed
    // script reads this column. See src/commerce/safe-columns.ts.
    description: text("description").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: doublePrecision("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
  },
  (t) => [index("restaurants_city").on(t.city)],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    name: text("name").notNull(),
    vegType: text("veg_type").$type<VegType>().notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: integer("spice_level").notNull(),
    allergens: text("allergens").array().$type<Allergen[]>().notNull(),
    price: integer("price").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: doublePrecision("rating").notNull(),
  },
  (t) => [
    index("dishes_restaurant").on(t.restaurantId),
    check("dishes_veg_type", sql`${t.vegType} in ('veg','egg','nonveg')`),
    check("dishes_price", sql`${t.price} > 0`),
  ],
);

/** Exactly one cart per user. It is emptied, not deleted, after an order. */
export const carts = pgTable("carts", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  // Goes up on every change. A confirmation is only good for one version.
  version: integer("version").notNull().default(0),
  // Allergens stated in a chat. They add to the profile's and outlive the order.
  extraAllergens: text("extra_allergens")
    .array()
    .$type<Allergen[]>()
    .notNull()
    .default(sql`'{}'`),
  // The limit for this order, and the lowest one there has been. An assistant
  // can raise the first, so an order above the second is asked about twice.
  statedLimit: integer("stated_limit"),
  lowestLimit: integer("lowest_limit"),
});

export const cartItems = pgTable(
  "cart_items",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => carts.userId, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    quantity: integer("quantity").notNull(),
    addedAt: time("added_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.dishId] }),
    check("cart_items_quantity", sql`${t.quantity} > 0`),
  ],
);

/** Proof that a preview was shown. Required, once, to place an order. */
export const confirmations = pgTable(
  "confirmations",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // 1 = from preview_order. 2 = the extra question for a large order.
    step: integer("step").notNull(),
    // Hash of the cart version, items, prices, total and delivery address.
    contentHash: text("content_hash").notNull(),
    expiresAt: time("expires_at").notNull(),
    usedAt: time("used_at"),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("confirmations_user").on(t.userId),
    check("confirmations_step", sql`${t.step} in (1, 2)`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    confirmationId: text("confirmation_id")
      .notNull()
      .references(() => confirmations.id),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    status: text("status").$type<OrderStatus>().notNull(),
    total: integer("total").notNull(),
    // What the user confirmed, frozen: address, restaurant name, ETA parts.
    snapshot: jsonb("snapshot").$type<OrderSnapshot>().notNull(),
    // Stored per order so changing the setting never rewrites old timelines.
    simSpeed: doublePrecision("sim_speed").notNull(),
    placedAt: time("placed_at").notNull(),
  },
  (t) => [
    index("orders_user").on(t.userId, t.placedAt),
    // Second line of defence: one confirmation can never make two orders.
    uniqueIndex("orders_confirmation").on(t.confirmationId),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    name: text("name").notNull(),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.dishId] })],
);

export const orderEvents = pgTable(
  "order_events",
  {
    id: serial("id").primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    status: text("status").$type<OrderStatus>().notNull(),
    at: time("at").notNull(),
  },
  (t) => [uniqueIndex("order_events_once").on(t.orderId, t.status)],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // The order the user has just been shown. Only their very next message can
    // approve it. The model never sees this column.
    pending: jsonb("pending").$type<PreviewCard>(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (t) => [index("conversations_user").on(t.userId, t.updatedAt)],
);

export const messages = pgTable(
  "messages",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    content: jsonb("content").$type<GenieMessage>().notNull(),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (t) => [index("messages_conversation").on(t.conversationId, t.id)],
);
