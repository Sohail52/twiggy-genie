"use client";

import type { OrderView } from "@/commerce/orders";
import { callApi } from "@/lib/client";
import { rupees, STATUS_LABEL, timeOfDay } from "@/lib/format";
import { ErrorText } from "./error-text";
import { useAction } from "./use-action";
import { isFinished, useOrder } from "./use-order";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

interface Props {
  orderId: string;
  /** Left out in the chat, where the first update brings the order. */
  initial?: OrderView;
}

export function OrderTracker({ orderId, initial }: Props) {
  const [order, setOrder] = useOrder(orderId, initial);
  const { busy, error, run } = useAction();
  if (!order) return <p className="card text-muted">Loading your order…</p>;
  const finished = isFinished(order);

  const cancel = () =>
    run(async () => setOrder(await callApi<OrderView>("POST", `/api/orders/${orderId}/cancel`)));

  const reachedAt = new Map(order.history.map((event) => [event.status, event.at]));
  const steps =
    order.status === "CANCELLED" ? order.history.map((event) => event.status) : [...STEPS];

  return (
    <div className="card">
      <p role="status" className="font-display text-2xl leading-tight font-bold">
        {STATUS_LABEL[order.status]}
      </p>
      {!finished && order.expectedDeliveryAt && (
        <p className="text-muted">Expected by {timeOfDay(order.expectedDeliveryAt)}</p>
      )}
      <ol className="my-4">
        {steps.map((step, index) => {
          const at = reachedAt.get(step);
          const nextReached = index + 1 < steps.length && reachedAt.has(steps[index + 1]);
          return (
            <li key={step} className={`flex gap-3 ${at ? "" : "text-muted"}`}>
              {/* The dot, and the line down to the next one. */}
              <span aria-hidden className="flex w-4 flex-col items-center">
                <span
                  className={`mt-1 size-4 shrink-0 rounded-full border-2 ${at ? "border-good bg-good" : "border-line bg-card"}`}
                />
                {index + 1 < steps.length && (
                  <span className={`w-0.5 grow ${nextReached ? "bg-good" : "bg-line"}`} />
                )}
              </span>
              <span className={`grow pb-4 ${step === order.status ? "font-bold" : ""}`}>
                {STATUS_LABEL[step]}
              </span>
              <span className="tabular-nums">{at ? timeOfDay(at) : "Not yet"}</span>
            </li>
          );
        })}
      </ol>
      <ul className="border-t border-line pt-3">
        {order.items.map((item) => (
          <li key={item.dishId} className="flex justify-between gap-3">
            <span>
              {item.quantity} × {item.name}
            </span>
            <span className="tabular-nums">{rupees(item.unitPrice * item.quantity)}</span>
          </li>
        ))}
        <li className="flex justify-between font-bold">
          <span>Total</span>
          <span className="tabular-nums">{rupees(order.total)}</span>
        </li>
      </ul>
      <p className="mt-3 text-muted">
        To {order.address.line}, {order.address.area}, {order.address.city}
      </p>
      <ErrorText>{error}</ErrorText>
      {order.canCancel && (
        <button onClick={cancel} disabled={busy} className="button-quiet mt-4">
          Cancel order
        </button>
      )}
    </div>
  );
}
