import type { ErrorCode } from "./errors";
import type { Allergen, Diet, VegType } from "./types";

export interface DishFacts {
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: Allergen[];
}

export interface EaterRules {
  diet: Diet;
  /** The profile's allergens plus any stated for this order. */
  allergens: readonly Allergen[];
}

export interface Block {
  code: Extract<ErrorCode, "ALLERGEN_BLOCKED" | "DIET_BLOCKED">;
  message: string;
}

const DIET_LABEL: Record<Diet, string> = {
  veg: "vegetarian",
  jain: "Jain",
  eggetarian: "eggetarian",
  nonveg: "non-vegetarian",
};

function fitsDiet(dish: DishFacts, diet: Diet): boolean {
  switch (diet) {
    case "nonveg":
      return true;
    case "eggetarian":
      return dish.vegType !== "nonveg";
    case "veg":
      return dish.vegType === "veg";
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly;
  }
}

/**
 * The one place that decides whether a person may eat a dish. Search, menus,
 * the cart, the preview and the final order all call it, so no client, and no
 * AI model, has a way around it. An empty list means the dish is allowed.
 */
export function blocksFor(dish: DishFacts, rules: EaterRules): Block[] {
  const blocks: Block[] = [];
  const found = dish.allergens.filter((allergen) => rules.allergens.includes(allergen));
  if (found.length > 0) {
    blocks.push({
      code: "ALLERGEN_BLOCKED",
      message: `${dish.name} contains ${found.join(" and ").replaceAll("_", " ")}, which you avoid.`,
    });
  }
  if (!fitsDiet(dish, rules.diet)) {
    blocks.push({
      code: "DIET_BLOCKED",
      message: `${dish.name} does not fit your ${DIET_LABEL[rules.diet]} diet.`,
    });
  }
  return blocks;
}
