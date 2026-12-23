import type { GenieData } from "@/genie/types";
import { rupees } from "@/lib/format";

interface Props {
  preview: GenieData["preview"];
  /** Present only while this is the order waiting for an answer. */
  onAnswer?: (answer: "yes" | "change") => void;
}

export function OrderPreview({ preview: { cart, reasons }, onAnswer }: Props) {
  return (
    <section aria-label="Order preview" className="card border-brand">
      <p className="text-sm text-muted">Check your order</p>
      <h3 className="text-xl leading-tight font-bold">{cart.restaurant?.name}</h3>
      <ul className="my-2">
        {cart.items.map((item) => (
          <li key={item.dish_id} className="flex justify-between gap-3">
            <span>
              {item.quantity} × {item.name}
            </span>
            <span className="tabular-nums">{rupees(item.line_total)}</span>
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 border-t border-line pt-2">
        <dt className="font-bold">Total</dt>
        <dd className="text-right font-bold tabular-nums">{rupees(cart.total)}</dd>
        <dt className="text-muted">Arrives in</dt>
        <dd className="text-right">{cart.eta_minutes} min</dd>
        <dt className="text-muted">Deliver to</dt>
        <dd className="text-right break-words">{cart.delivery_address}</dd>
      </dl>
      {onAnswer && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={() => onAnswer("yes")} className="button grow">
            {reasons ? "Yes, order anyway" : `Yes, order for ${rupees(cart.total)}`}
          </button>
          <button onClick={() => onAnswer("change")} className="button-quiet">
            Change something
          </button>
        </div>
      )}
    </section>
  );
}
