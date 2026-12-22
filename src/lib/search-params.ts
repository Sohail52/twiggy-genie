import { z } from "zod";
import type { SearchInput } from "@/commerce/search";

const text = z
  .string()
  .trim()
  .transform((value) => value || undefined);
const number = text.transform((value) => (value === undefined ? undefined : Number(value)));
const flag = z.enum(["true", "false", ""]).transform((value) => value === "true");

/** Query strings are all text. This gives each filter its proper type. */
const filters = z
  .object({
    query: text,
    cuisine: text,
    vegOnly: flag,
    maxPrice: number,
    minRating: number,
    maxEtaMinutes: number,
    minSpice: number,
    maxSpice: number,
    excludeAllergens: text.transform((value) => value?.split(",")),
    includeClosed: flag,
    sort: text,
    limit: number,
    dishesPerRestaurant: number,
  })
  .partial();

/** The result still goes through searchInput, which checks the values. */
export function parseSearchParams(params: Record<string, unknown>): SearchInput {
  return filters.parse(params) as SearchInput;
}
