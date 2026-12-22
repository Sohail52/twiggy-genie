"use client";

import { useEffect, useState } from "react";
import type { OrderView } from "@/commerce/orders";
import { callApi } from "@/lib/client";
import { rupees, STATUS_LABEL, timeOfDay } from "@/lib/format";
import { ErrorText } from "./error-text";
import { useAction } from "./use-action";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
const REFRESH_MS = 5000;

export function OrderTracker({ initial }: { initial: OrderView }) {
  const [order, setOrder] = useState(initial);
  const { busy, error, run } = useAction();
  const finished = order.status === "DELIVERED" || order.status === "CANCELLED";

  useEffect(() => {
    if (finished) return;
    const timer = setInterval(() => {
      // A missed refresh is harmless: the next one catches up.
      callApi<OrderView>("GET", `/api/orders/${order.id}`).then(setOrder, () => {});
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [finished, order.id]);

  const cancel = () =>
    run(async () => setOrder(await callApi<OrderView>("POST", `/api/orders/${order.id}/cancel`)));

  const reachedAt = new Map(order.history.map((event) => [event.status, event.at]));
  const steps =
    order.status === "CANCELLED" ? order.history.map((event) => event.status) : [...STEPS];

  return (
    <div className="card">
      <p role="status" className="text-lg font-bold">
        {STATUS_LABEL[order.status]}
      </p>
      {!finished && order.expectedDeliveryAt && (
        <p className="text-muted">Expected by {timeOfDay(order.expectedDeliveryAt)}</p>
      )}
      <ol className="my-4 space-y-2">
        {steps.map((step) => {
          const at = reachedAt.get(step);
          return (
            <li key={step} className={`flex justify-between ${at ? "" : "text-muted"}`}>
              <span>
                <span aria-hidden className="mr-2">
                  {at ? "●" : "○"}
                </span>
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
