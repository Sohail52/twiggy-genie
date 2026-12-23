import { rupees } from "@/lib/format";

export interface SimilarCard {
  because: string;
  name: string;
  /** The name without "(Regular)" or "(Combo)", which is all a small card needs. */
  shortName: string;
  restaurant: string;
  price: number;
  minutes: number;
}

/** New dishes that are close to ones the user has ordered, each with the reason. */
export function SimilarDishes({
  dishes,
  onPick,
}: {
  dishes: SimilarCard[];
  onPick: (dish: SimilarCard) => void;
}) {
  return (
    <section aria-label="New dishes like your past orders">
      <h2 className="mb-3 text-center text-lg font-bold">Because you ordered…</h2>
      <ul className="grid gap-3 sm:grid-cols-3">
        {dishes.map((dish) => (
          <li key={dish.name}>
            <button
              onClick={() => onPick(dish)}
              className="card h-full w-full cursor-pointer text-left hover:border-brand"
            >
              <span className="block truncate text-sm text-muted">{dish.because}</span>
              <span className="mt-1 block truncate font-medium">Try {dish.shortName}</span>
              <span className="mt-1 block text-sm">
                {rupees(dish.price)} · {dish.minutes} min
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
