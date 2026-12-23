export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;

/** "tree_nut" becomes "tree nut". */
export const allergenLabel = (allergen: string) => allergen.replaceAll("_", " ");

export const STATUS_LABEL = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
} as const;

export const DIET_LABEL = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-vegetarian",
} as const;

/** "Today", "Yesterday" or "18 Dec", in India. */
export function dayLabel(at: Date | string): string {
  const day = (date: Date) =>
    date.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
  const label = day(new Date(at));
  if (label === day(new Date())) return "Today";
  return label === day(new Date(Date.now() - 24 * 60 * 60 * 1000)) ? "Yesterday" : label;
}

/** All users are in India, wherever the server or the browser is. */
export const timeOfDay = (at: Date | string) =>
  new Date(at).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
  });
