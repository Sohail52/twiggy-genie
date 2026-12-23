import { z } from "zod";
import { MAX_QUANTITY_PER_DISH } from "@/commerce/config";
import { ALLERGENS, CUISINES, DIETS, ORDER_STATUSES, VEG_TYPES } from "@/commerce/types";

// Names are snake_case here because the brief and the dataset use it. Outputs
// are parsed with these schemas, which drops any field that is not listed.

const rupees = (what: string) => z.number().int().describe(`${what}, in rupees`);
const spice = z.number().int().min(0).max(5);
const allergenWords = z
  .array(z.string().max(40))
  .max(20)
  .describe(`Allergens the user mentioned, such as ${ALLERGENS.join(", ")}`);

export const searchArgs = z.object({
  query: z
    .string()
    .max(100)
    .optional()
    .describe(
      "Words in a dish name, restaurant name or cuisine. All must match, so use only the food's " +
        "name, such as 'paneer biryani'. Put price, spice, diet and time in their own fields.",
    ),
  cuisine: z.enum(CUISINES).optional(),
  veg_only: z.boolean().optional().describe("The user's own diet is always applied without this"),
  max_price: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Highest price of one dish, in rupees"),
  min_rating: z.number().min(0).max(5).optional().describe("Lowest restaurant rating"),
  max_eta_minutes: z.number().int().positive().optional().describe("Longest delivery time"),
  min_spice: spice.optional().describe("0 is none, 5 is hottest. Use 3 for 'spicy'"),
  max_spice: spice.optional().describe("Use 1 for 'mild'"),
  avoid_allergens: allergenWords.optional(),
  include_closed: z.boolean().optional().describe("Also list closed restaurants"),
  sort: z.enum(["rating", "price", "eta", "spice"]).optional().describe("Default: rating"),
  limit: z.number().int().min(1).max(20).optional().describe("Restaurants to return, default 10"),
});

export const menuArgs = z.object({
  restaurant_id: z.string().max(20).describe("Such as R001"),
});

export const addArgs = z.object({
  dish_id: z.string().max(20).describe("Such as D0001"),
  quantity: z.number().int().min(0).max(MAX_QUANTITY_PER_DISH).optional().describe("Default 1"),
  mode: z
    .enum(["add", "set"])
    .optional()
    .describe(
      "'add' (default) adds to what is in the cart. 'set' makes the quantity exact: for 'make it " +
        "two' use set with 2, and to remove a dish use set with 0.",
    ),
  replaces_dish_id: z
    .string()
    .max(20)
    .optional()
    .describe("For a swap: a dish in the cart to take out in the same step"),
  start_new_cart: z
    .boolean()
    .optional()
    .describe("Empties the cart first. Only when the user agreed to change restaurant"),
  max_total: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      "Limit the user stated for the whole order, in rupees. The order cannot exceed it. After a " +
        "raise, an order above the first limit is asked about twice",
    ),
  avoid_allergens: allergenWords.optional(),
});

export const noArgs = z.object({});

export const placeArgs = z.object({
  confirmation_id: z.string().min(1).max(100).describe("From preview_order"),
});

export const trackArgs = z.object({
  order_id: z.string().max(60).optional().describe("Leave out for the latest order"),
});

export const cancelArgs = z.object({ order_id: z.string().max(60) });

const dish = z.object({
  dish_id: z.string(),
  name: z.string(),
  price: rupees("Price"),
  veg_type: z.enum(VEG_TYPES),
  jain_friendly: z.boolean(),
  spice_level: spice,
  allergens: z.array(z.enum(ALLERGENS)),
  rating: z.number(),
  eta_minutes: z.number().int(),
});

const restaurant = z.object({
  restaurant_id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.enum(CUISINES),
  rating: z.number(),
  is_open: z.boolean(),
  open_hours: z.string(),
});

export const searchResult = z.object({
  applied: z
    .object({
      city: z.string(),
      diet: z.enum(DIETS),
      avoided_allergens: z.array(z.enum(ALLERGENS)),
    })
    .describe("The user's rules. Every dish below already satisfies them"),
  total_restaurants: z.number().int(),
  restaurants: z.array(
    restaurant.extend({ matching_dishes: z.number().int(), dishes: z.array(dish) }),
  ),
  alternatives: z
    .array(dish.extend({ restaurant_id: z.string(), restaurant_name: z.string() }))
    .describe(
      "Only when nothing matched: the closest dishes the user can safely have. Not what was asked " +
        "for, so ask before adding one",
    ),
  note: z.string().describe("What was left out, and why"),
});

export const menuResult = z.object({
  restaurant,
  delivers_to_user: z.boolean(),
  dishes: z.array(
    dish.extend({
      allowed: z.boolean(),
      blocked_because: z.array(z.string()),
    }),
  ),
});

export const cartResult = z.object({
  restaurant: z.object({ restaurant_id: z.string(), name: z.string() }).nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      quantity: z.number().int(),
      unit_price: rupees("Price of one"),
      line_total: rupees("Price of this line"),
      spice_level: spice,
      allergens: z.array(z.enum(ALLERGENS)),
    }),
  ),
  total: rupees("Total, with no other fees"),
  max_total: z.number().int().nullable().describe("The limit the user set for this order"),
  eta_minutes: z.number().int().nullable(),
  delivery_address: z.string().describe("From the user's profile. No tool can change it"),
  profile: z.object({
    diet: z.enum(DIETS),
    avoided_allergens: z.array(z.enum(ALLERGENS)),
    budget: rupees("Usual budget for an order"),
  }),
  problems: z
    .array(z.object({ code: z.string(), message: z.string() }))
    .describe("Each of these must be fixed before the order can be previewed"),
});

const confirmation = {
  confirmation_id: z.string(),
  expires_at: z.iso.datetime(),
};

export const previewResult = z.object({
  ...confirmation,
  cart: cartResult,
  needs_second_confirmation: z.boolean(),
  second_confirmation_reasons: z.array(z.string()),
  next_step: z.string(),
});

export const orderResult = z.object({
  order_id: z.string(),
  status: z.enum(ORDER_STATUSES),
  status_text: z.string().describe("What the status means. Tell the user this, and no more"),
  restaurant: z.string(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      quantity: z.number().int(),
      unit_price: rupees("Price of one"),
    }),
  ),
  total: rupees("Total"),
  delivery_address: z.string(),
  placed_at: z.iso.datetime(),
  eta_minutes: z.number().int().describe("Minutes from placing to delivery"),
  expected_delivery_at: z.iso.datetime().nullable().describe("The simulator runs faster than life"),
  can_cancel: z.boolean(),
  history: z.array(z.object({ status: z.enum(ORDER_STATUSES), at: z.iso.datetime() })),
});

export const placeResult = z.object({
  placed: z.boolean(),
  order: orderResult.optional().describe("Present when the order was placed"),
  reconfirm: z
    .object({ ...confirmation, reasons: z.array(z.string()), next_step: z.string() })
    .optional()
    .describe("Present when a second confirmation is needed. Nothing has been ordered yet"),
});
