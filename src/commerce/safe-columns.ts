import { getTableColumns } from "drizzle-orm";
import { restaurants } from "@/db/schema";

// Descriptions can carry prompt injections. Leaving the column out here means
// the text never enters the application, so no later code can leak it.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { description, ...columns } = getTableColumns(restaurants);

/** Every restaurant column except the untrusted description. */
export const safeRestaurantColumns = columns;
