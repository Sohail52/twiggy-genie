import "dotenv/config";
import { afterAll } from "vitest";
import { closeDb } from "@/db";

// Every test file talks to the test database, never the development one.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.ORDER_SIM_SPEED = "5";

afterAll(closeDb);
