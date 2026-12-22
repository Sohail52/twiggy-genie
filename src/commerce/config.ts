/** An order above this many rupees always needs a second confirmation. */
export const HIGH_VALUE_LIMIT = 2000;

export const CONFIRMATION_TTL_MINUTES = 10;

export const MAX_QUANTITY_PER_DISH = 50;

/** Average courier speed over the straight-line distance. */
export const COURIER_KMH = 25;

/** How many times faster than real life orders move. Default 5. */
export function simulatorSpeed(): number {
  const speed = Number(process.env.ORDER_SIM_SPEED ?? 5);
  return Number.isFinite(speed) && speed > 0 ? speed : 5;
}
