import "dotenv/config";
import { closeDb, getDb } from "@/db";
import { seed } from "@/db/seed";

async function main() {
  const counts = await seed(getDb());
  console.log(`Seeded ${counts.restaurants} restaurants and ${counts.dishes} dishes.`);
}

main()
  .finally(closeDb)
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
