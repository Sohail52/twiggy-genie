"use client";

import { useRouter } from "next/navigation";
import type { Menu } from "@/commerce/search";
import { callApi } from "@/lib/client";
import { allergenLabel, rupees } from "@/lib/format";
import { ErrorText } from "./error-text";
import { DietMark } from "./icons";
import { useAction } from "./use-action";

type Dish = Omit<Menu["dishes"][number], "allowed" | "blocks"> &
  Partial<Pick<Menu["dishes"][number], "blocks">>;

const VEG_LABEL = { veg: "Veg", egg: "Contains egg", nonveg: "Non-veg" } as const;

export function DishRow({ dish, canOrder }: { dish: Dish; canOrder: boolean }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const blocks = dish.blocks ?? [];

  const add = () =>
    run(async () => {
      await callApi("POST", "/api/cart", { dishId: dish.id });
      router.refresh();
    });

  return (
    <li className="flex items-start justify-between gap-3 border-t border-line py-3">
      <div className={blocks.length > 0 ? "text-muted" : undefined}>
        <p className="flex items-center gap-2 font-medium">
          <DietMark type={dish.vegType} />
          {dish.name}
        </p>
        <p className="text-sm text-muted">
          {VEG_LABEL[dish.vegType]}
          {dish.jainFriendly && ", Jain-friendly"} · Spice {dish.spiceLevel}/5 · {dish.rating}★ ·{" "}
          {dish.etaMinutes} min
        </p>
        <p className="text-sm text-muted">
          {dish.allergens.length > 0
            ? `Contains ${dish.allergens.map(allergenLabel).join(", ")}`
            : "No listed allergens"}
        </p>
        {blocks.map((block) => (
          <p key={block.code} className="text-sm text-bad">
            {block.message}
          </p>
        ))}
        <ErrorText>{error}</ErrorText>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <span className="font-medium tabular-nums">{rupees(dish.price)}</span>
        <button
          onClick={add}
          disabled={busy || !canOrder || blocks.length > 0}
          aria-label={`Add ${dish.name}, ${rupees(dish.price)}`}
          className="button-quiet border-brand font-medium text-brand hover:bg-brand-soft"
        >
          Add
        </button>
      </div>
    </li>
  );
}
