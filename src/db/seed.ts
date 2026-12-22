import { getTableColumns, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { z } from "zod";
import { ALLERGENS, CUISINES, VEG_TYPES } from "@/commerce/types";
import { CITY_NAMES } from "@/commerce/locations";
import dishData from "../../data/dishes.json";
import restaurantData from "../../data/restaurants.json";
import type { Db } from "./index";
import { dishes, restaurants } from "./schema";

const rating = z.number().min(0).max(5);

const restaurantRow = z
  .strictObject({
    id: z.string().regex(/^R\d{3}$/),
    name: z.string().min(1),
    city: z.enum(CITY_NAMES),
    cuisine: z.enum(CUISINES),
    description: z.string(),
    lat: z.number().min(8).max(37),
    lng: z.number().min(68).max(98),
    rating,
    open_hours: z.string().regex(/^\d\d:\d\d-\d\d:\d\d$/),
    is_open: z.boolean(),
    price_band: z.number().int().min(1).max(4),
  })
  .transform(({ open_hours, is_open, price_band, ...row }) => ({
    ...row,
    openHours: open_hours,
    isOpen: is_open,
    priceBand: price_band,
  }));

const dishRow = z
  .strictObject({
    id: z.string().regex(/^D\d{4}$/),
    restaurant_id: z.string().regex(/^R\d{3}$/),
    name: z.string().min(1),
    veg_type: z.enum(VEG_TYPES),
    jain_friendly: z.boolean(),
    // The dataset README says 1 to 5, but 430 dishes have 0.
    spice_level: z.number().int().min(0).max(5),
    allergens: z.array(z.enum(ALLERGENS)),
    price: z.number().int().positive(),
    prep_minutes: z.number().int().positive(),
    rating,
  })
  .transform(({ restaurant_id, veg_type, jain_friendly, spice_level, prep_minutes, ...row }) => ({
    ...row,
    restaurantId: restaurant_id,
    vegType: veg_type,
    jainFriendly: jain_friendly,
    spiceLevel: spice_level,
    prepMinutes: prep_minutes,
  }));

/** On a repeat run, overwrite each row with the dataset's values. */
function overwrite(table: PgTable): Record<string, SQL> {
  return Object.fromEntries(
    Object.entries(getTableColumns(table)).map(([key, column]) => [
      key,
      sql.raw(`excluded."${column.name}"`),
    ]),
  );
}

/** Loads the dataset. Safe to run again: it updates rows and adds no copies. */
export async function seed(db: Db) {
  const restaurantRows = z.array(restaurantRow).length(120).parse(restaurantData);
  const dishRows = z.array(dishRow).length(3000).parse(dishData);

  await db.transaction(async (tx) => {
    await tx
      .insert(restaurants)
      .values(restaurantRows)
      .onConflictDoUpdate({ target: restaurants.id, set: overwrite(restaurants) });
    for (let start = 0; start < dishRows.length; start += 1000) {
      await tx
        .insert(dishes)
        .values(dishRows.slice(start, start + 1000))
        .onConflictDoUpdate({ target: dishes.id, set: overwrite(dishes) });
    }
  });
  return {
    restaurants: restaurantRows.length,
    dishes: dishRows.length,
  };
}
