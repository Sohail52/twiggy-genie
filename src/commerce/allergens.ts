import { CommerceError } from "./errors";
import { ALLERGENS, type Allergen } from "./types";

/** Everyday words people use, mapped to the dataset's allergens. */
const SYNONYMS: Record<string, Allergen[]> = {
  milk: ["dairy"],
  lactose: ["dairy"],
  butter: ["dairy"],
  cheese: ["dairy"],
  paneer: ["dairy"],
  wheat: ["gluten"],
  groundnut: ["peanut"],
  soya: ["soy"],
  soybean: ["soy"],
  prawn: ["shellfish"],
  shrimp: ["shellfish"],
  crab: ["shellfish"],
  crustacean: ["shellfish"],
  almond: ["tree_nut"],
  cashew: ["tree_nut"],
  pistachio: ["tree_nut"],
  walnut: ["tree_nut"],
  // "Nuts" is ambiguous, so take the safe reading: both kinds.
  nut: ["peanut", "tree_nut"],
};

function parseOne(input: string): Allergen[] {
  const word = input
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  for (const candidate of [word, word.replace(/s$/, "")]) {
    const exact = ALLERGENS.find((allergen) => allergen === candidate);
    if (exact) return [exact];
    if (Object.hasOwn(SYNONYMS, candidate)) return SYNONYMS[candidate];
  }
  // Ignoring a word we do not know could hurt someone, so refuse it instead.
  throw new CommerceError(
    "UNKNOWN_ALLERGEN",
    `Our menus do not label "${input}", so we cannot check for it. We can check for: ${ALLERGENS.join(", ")}.`,
    { known: ALLERGENS },
  );
}

export function parseAllergens(inputs: readonly string[]): Allergen[] {
  return [...new Set(inputs.flatMap(parseOne))].sort();
}
