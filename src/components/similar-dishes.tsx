import { rupees } from "@/lib/format";
import { Icon } from "./icons";

export interface SimilarCard {
  because: string;
  name: string;
  restaurant: string;
  price: number;
  minutes: number;
  difference: string;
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
      <h3 className="mb-2 text-lg font-bold">New for you, close to what you like</h3>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {dishes.map((dish) => (
          <li key={dish.name}>
            <button
              onClick={() => onPick(dish)}
              className="card flex h-full w-full cursor-pointer flex-col text-left hover:border-brand"
            >
              <span className="block text-sm text-muted">Because you ordered {dish.because}</span>
              <span className="mt-1 block font-medium">{dish.name}</span>
              <span className="block">{dish.restaurant}</span>
              <span className="mt-2 flex items-center gap-1.5 text-sm">
                <span className="font-bold">{rupees(dish.price)}</span>
                <Icon name="clock" className="ml-2 size-4 text-muted" />
                {dish.minutes} min
              </span>
              <span className="block text-sm text-muted first-letter:uppercase">
                {dish.difference}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
