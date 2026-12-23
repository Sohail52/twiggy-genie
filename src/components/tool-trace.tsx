import type { DynamicToolUIPart } from "ai";
import { allergenLabel, rupees, STATUS_LABEL } from "@/lib/format";

type Data = Record<string, unknown>;

/** What Genie looked for, in words: "biryani, spice 4+, up to ₹500". */
function searchWords(input: Data): string {
  const avoid = input.avoid_allergens as string[] | undefined;
  return [
    input.query && `“${input.query}”`,
    input.cuisine,
    input.veg_only && "veg only",
    input.min_spice !== undefined && `spice ${input.min_spice}+`,
    input.max_spice !== undefined && `spice up to ${input.max_spice}`,
    input.max_price && `up to ${rupees(input.max_price as number)}`,
    input.min_rating && `rated ${input.min_rating}+`,
    input.max_eta_minutes && `within ${input.max_eta_minutes} min`,
    avoid?.length && `without ${avoid.map(allergenLabel).join(", ")}`,
  ]
    .filter(Boolean)
    .join(", ");
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function cartWords(cart: Data): string {
  const items = cart.items as { name: string; quantity: number }[];
  return items.length > 0
    ? `Cart: ${items.map((item) => `${item.quantity} × ${item.name}`).join(", ")} · ${rupees(cart.total as number)}`
    : "Cart is empty";
}

/** One readable line for a finished tool call. */
function describe(name: string, input: Data, output: Data): string {
  switch (name) {
    case "search_restaurants":
      return `Searched ${searchWords(input) || "everything nearby"} · ${plural(output.total_restaurants as number, "restaurant")}`;
    case "get_menu":
      return `Read the menu of ${(output.restaurant as { name: string }).name}`;
    case "add_to_cart":
      return cartWords(output);
    case "view_cart":
      return `Checked the cart. ${cartWords(output)}`;
    case "preview_order":
      return "Checked the whole order";
    case "place_order":
      return output.placed ? "Placed the order" : "Asked for a second yes";
    case "track_order":
      return `Checked the order: ${STATUS_LABEL[output.status as keyof typeof STATUS_LABEL]}`;
    case "cancel_order":
      return "Cancelled the order";
    default:
      return name;
  }
}

const WORKING: Record<string, string> = {
  search_restaurants: "Searching",
  get_menu: "Reading a menu",
  add_to_cart: "Updating the cart",
  view_cart: "Checking the cart",
  preview_order: "Checking the order",
  place_order: "Placing the order",
  track_order: "Checking the order",
  cancel_order: "Cancelling the order",
};

/** A tool call as a readable line that opens to show exactly what was sent and returned. */
export function ToolTrace({ part }: { part: DynamicToolUIPart }) {
  const working = WORKING[part.toolName] ?? part.toolName;
  if (part.state !== "output-available" && part.state !== "output-error") {
    return <p className="text-sm text-muted">{working}…</p>;
  }
  const output = (part.state === "output-available" ? part.output : null) as Data | null;
  const refusal = output?.error as { message: string } | undefined;
  const line =
    output && !refusal
      ? describe(part.toolName, part.input as Data, output)
      : `${working} did not work: ${refusal?.message ?? "no answer"}`;
  return (
    <details className="w-fit max-w-full rounded-xl border border-line bg-paper px-3 py-1.5 text-sm text-muted">
      <summary className="cursor-pointer">
        <span aria-hidden className={refusal || !output ? "text-bad" : "text-good"}>
          {refusal || !output ? "✕" : "✓"}
        </span>{" "}
        {line}
      </summary>
      <pre className="mt-1 max-h-60 overflow-auto border-t border-line py-2 text-xs">
        {part.toolName} {JSON.stringify(part.input, null, 2)}
        {"\n\n"}
        {JSON.stringify(output ?? "No answer", null, 2)}
      </pre>
    </details>
  );
}
