import "dotenv/config";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, getDb } from "@/db";

async function main() {
  await migrate(getDb(), { migrationsFolder: "drizzle" });
  console.log("Migrations are up to date.");
}

main()
  .finally(closeDb)
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
