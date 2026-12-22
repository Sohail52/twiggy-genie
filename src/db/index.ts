import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;
/** A database handle inside a transaction. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// Next.js reloads modules in development. Keeping the pool on globalThis stops
// every reload from opening a new set of connections.
const globals = globalThis as unknown as { twiggyDb?: Db };

function connect(): Db {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 60_000 });
  // Without a listener, a dropped idle connection would crash the process.
  pool.on("error", (error) => console.error("Idle database client:", error.message));
  return drizzle(pool, { schema });
}

/** Connects on first use, so building the app does not need a database. */
export function getDb(): Db {
  return (globals.twiggyDb ??= connect());
}

export async function closeDb(): Promise<void> {
  const db = globals.twiggyDb as (Db & { $client: Pool }) | undefined;
  globals.twiggyDb = undefined;
  await db?.$client.end();
}
