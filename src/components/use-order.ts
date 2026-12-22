"use client";

import { useEffect, useState } from "react";
import type { OrderView } from "@/commerce/orders";

export const isFinished = (order: OrderView) =>
  order.status === "DELIVERED" || order.status === "CANCELLED";

/** An order that updates itself as the server pushes each new status. */
export function useOrder(orderId: string, initial: OrderView | null = null) {
  const [order, setOrder] = useState(initial);
  const finished = order !== null && isFinished(order);

  useEffect(() => {
    if (finished) return;
    // The browser reconnects by itself when the connection drops.
    const source = new EventSource(`/api/orders/${orderId}/events`);
    source.onmessage = (event) => setOrder(JSON.parse(event.data));
    return () => source.close();
  }, [finished, orderId]);

  return [order, setOrder] as const;
}
