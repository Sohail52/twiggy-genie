import "dotenv/config";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, getDb } from "../src/db";
import { seed } from "../src/db/seed";

export default async function setup() {
  if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is not set");
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  await migrate(getDb(), { migrationsFolder: "drizzle" });
  await seed(getDb());
  await closeDb();
}
