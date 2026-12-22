import type { OrderStatus } from "./types";

export type ActiveStatus = Exclude<OrderStatus, "CANCELLED">;

export interface Timeline {
  placedAt: Date;
  prepMinutes: number;
  travelMinutes: number;
  /** 5 means that one real minute counts as five simulated minutes. */
  speed: number;
}

/**
 * When an order reaches each status. This is plain arithmetic on the time the
 * order was placed, so it needs no background job, gives the same answer after
 * a restart, and always ends exactly at the promised ETA.
 */
export function timeline(order: Timeline): { status: ActiveStatus; at: Date }[] {
  const minutes: [ActiveStatus, number][] = [
    ["PLACED", 0],
    ["ACCEPTED", 2],
    ["PREPARING", 5],
    ["OUT_FOR_DELIVERY", Math.max(6, order.prepMinutes)],
    ["DELIVERED", Math.max(6, order.prepMinutes) + Math.max(1, order.travelMinutes)],
  ];
  return minutes.map(([status, minute]) => ({
    status,
    at: new Date(order.placedAt.getTime() + (minute * 60_000) / order.speed),
  }));
}

/** The steps that should have happened by `now`, oldest first. */
export function stepsReached(order: Timeline, now: Date) {
  return timeline(order).filter((step) => step.at <= now);
}
