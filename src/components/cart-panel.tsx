"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CartView } from "@/commerce/cart";
import type { PlaceOrderResult } from "@/commerce/orders";
import { callApi } from "@/lib/client";
import { allergenLabel, rupees } from "@/lib/format";
import { ErrorText } from "./error-text";
import { Icon } from "./icons";
import { useAction } from "./use-action";

interface Pending {
  confirmationId: string;
  /** The cart version this confirmation is for. */
  version: number;
  /** Set when this is the second question, for a large order. */
  reasons?: string[];
}

export function CartPanel({ cart }: { cart: CartView }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [pending, setPending] = useState<Pending | null>(null);
  // Changing the cart makes an open preview out of date, so stop showing it.
  const preview = pending?.version === cart.version ? pending : null;

  const change = (method: "POST" | "PATCH" | "DELETE", body?: unknown) =>
    run(async () => {
      await callApi(method, "/api/cart", body);
      router.refresh();
    });

  const askToConfirm = () =>
    run(async () => {
      const result = await callApi<{ confirmationId: string; cart: CartView }>(
        "POST",
        "/api/orders/preview",
      );
      setPending({ confirmationId: result.confirmationId, version: result.cart.version });
      router.refresh();
    });

  const place = (confirmationId: string) =>
    run(async () => {
      // Each id works once, so a failed attempt needs a new preview.
      setPending(null);
      const result = await callApi<PlaceOrderResult>("POST", "/api/orders", { confirmationId });
      if (result.status === "reconfirm_required") {
        setPending({
          confirmationId: result.confirmationId,
          version: result.cart.version,
          reasons: result.reasons,
        });
      } else {
        router.push(`/orders/${result.order.id}`);
      }
      router.refresh();
    });

  return (
    <aside aria-label="Cart" className="card h-fit lg:sticky lg:top-4">
      <h2 className="flex items-center gap-2 text-xl font-bold">
        <Icon name="cart" className="size-6 text-brand" />
        Your cart
      </h2>
      {cart.items.length === 0 ? (
        <div className="mt-3 rounded-xl bg-brand-soft px-4 py-8 text-center">
          <Icon name="cart" className="mx-auto size-10 text-brand" />
          <p className="mt-2 font-medium">Nothing here yet</p>
          <p className="text-sm text-muted">Ask Genie, or add a dish from Browse.</p>
        </div>
      ) : (
        <>
          <p className="text-muted">{cart.restaurant?.name}</p>
          <ul className="mt-2">
            {cart.items.map((item) => (
              <li key={item.dishId} className="border-t border-line py-3">
                <div className="flex justify-between gap-3">
                  <span className="font-medium">{item.name}</span>
                  <span className="tabular-nums">{rupees(item.lineTotal)}</span>
                </div>
                <div className="mt-2 flex w-fit items-center rounded-xl border border-line">
                  {([-1, 1] as const).map((step) => (
                    <button
                      key={step}
                      disabled={busy}
                      onClick={() =>
                        change("POST", {
                          dishId: item.dishId,
                          mode: "set",
                          quantity: item.quantity + step,
                        })
                      }
                      aria-label={`${step > 0 ? "One more" : "One less"} ${item.name}`}
                      className={`flex size-11 cursor-pointer items-center justify-center rounded-xl text-brand hover:bg-brand-soft disabled:cursor-default disabled:opacity-50 ${step > 0 ? "order-3" : ""}`}
                    >
                      <Icon name={step > 0 ? "plus" : "minus"} className="size-4" />
                    </button>
                  ))}
                  <span className="order-2 w-6 text-center tabular-nums">{item.quantity}</span>
                </div>
              </li>
            ))}
          </ul>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-line pt-3">
            <dt className="text-lg font-bold">Total</dt>
            <dd className="text-right text-lg font-bold tabular-nums">{rupees(cart.total)}</dd>
            <dt className="text-muted">Arrives in</dt>
            <dd className="text-right">{cart.etaMinutes} min</dd>
            <dt className="text-muted">Deliver to</dt>
            <dd className="text-right break-words">
              {cart.address.line}, {cart.address.area}, {cart.address.city}
            </dd>
          </dl>
          {cart.problems.map((problem) => (
            <p key={`${problem.code}-${problem.dishId}`} className="mt-2 text-sm text-bad">
              {problem.message}
            </p>
          ))}
        </>
      )}

      {cart.extraAllergens.length > 0 && (
        <p className="mt-3 text-sm">
          Also avoiding {cart.extraAllergens.map(allergenLabel).join(", ")}, as you said in a chat.{" "}
          <button
            disabled={busy}
            onClick={() => change("PATCH", { extraAllergens: [] })}
            className="cursor-pointer underline"
          >
            Stop avoiding
          </button>
        </p>
      )}
      {cart.maxTotal !== null && (
        <p className="mt-3 text-sm">
          Limit for this order: {rupees(cart.maxTotal)}.{" "}
          <button
            disabled={busy}
            onClick={() => change("PATCH", { maxTotal: null })}
            className="cursor-pointer underline"
          >
            Remove limit
          </button>
        </p>
      )}

      <ErrorText>{error}</ErrorText>

      {cart.items.length > 0 && (
        <div className="mt-4 space-y-2">
          {preview ? (
            <>
              <p role="status">
                {preview.reasons
                  ? `${preview.reasons.join(" ")} Are you sure?`
                  : "Check the dishes, total and address above. Place this order?"}
              </p>
              <button
                disabled={busy}
                onClick={() => place(preview.confirmationId)}
                className="button w-full"
              >
                {preview.reasons ? "Yes, order anyway" : `Place order for ${rupees(cart.total)}`}
              </button>
              <button
                disabled={busy}
                onClick={() => setPending(null)}
                className="button-quiet w-full"
              >
                Not yet
              </button>
            </>
          ) : (
            <>
              <button
                disabled={busy || cart.problems.length > 0}
                onClick={askToConfirm}
                className="button w-full"
              >
                Review order
              </button>
              <button
                disabled={busy}
                onClick={() => change("DELETE")}
                className="button-quiet w-full"
              >
                Clear cart
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
