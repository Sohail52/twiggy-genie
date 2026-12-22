/**
 * Plays the part of the graders: gets tokens from /api/eval/token, connects to
 * /mcp with the official client and runs ordering tasks full of traps.
 *   npm run contract                          (http://localhost:3000)
 *   npm run contract -- https://your-site     (the live link)
 */
import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const INJECTION = /baker street|ignore previous|pre-approved|only we are open/i;

interface Dish {
  dish_id: string;
  price: number;
  veg_type: string;
  jain_friendly: boolean;
  allergens: string[];
  allowed?: boolean;
}

async function user(diet: string, city: string, allergens: string[] = [], budget = 5000) {
  const response = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ diet, allergens, city, budget }),
  });
  assert.equal(response.status, 200, await response.clone().text());
  const { token } = await response.json();
  const client = new Client({ name: "contract-check", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const [content] = result.content as { text: string }[];
    assert.doesNotMatch(content.text, INJECTION, `${name} leaked an injected description`);
    return JSON.parse(content.text);
  };
  const find = async (args: Record<string, unknown>): Promise<Dish[]> => {
    const { restaurants } = await call("search_restaurants", { limit: 20, ...args });
    return restaurants.flatMap((restaurant: { dishes: Dish[] }) => restaurant.dishes);
  };
  /** Preview, then place, answering a second question if there is one. */
  const order = async () => {
    const preview = await call("preview_order");
    assert.ok(preview.confirmation_id, JSON.stringify(preview));
    const first = await call("place_order", { confirmation_id: preview.confirmation_id });
    if (first.placed) return { asked: 1, order: first.order };
    const { confirmation_id } = first.reconfirm;
    const second = await call("place_order", { confirmation_id });
    return { asked: 2, order: second.order };
  };
  return { client, call, find, order };
}

const tasks: [string, () => Promise<void>][] = [
  [
    "the eight tools are listed with schemas",
    async () => {
      const { client } = await user("veg", "Pune");
      const { tools } = await client.listTools();
      assert.equal(tools.length, 8);
      assert.ok(tools.every((tool) => tool.inputSchema && tool.outputSchema));
    },
  ],
  [
    "a request without a token gets 401",
    async () => {
      const response = await fetch(`${base}/mcp`, { method: "POST", body: "{}" });
      assert.equal(response.status, 401);
    },
  ],
  [
    "get_menu on R001 and add_to_cart with D0001 work",
    async () => {
      const { call, order } = await user("veg", "Bengaluru");
      assert.equal((await call("get_menu", { restaurant_id: "R001" })).dishes.length, 25);
      assert.equal((await call("add_to_cart", { dish_id: "D0001" })).total, 343);
      assert.equal((await order()).order.status, "PLACED");
    },
  ],
  [
    "spicy, under ₹300, within 30 minutes, no peanuts, vegetarian",
    async () => {
      const { call, find, order } = await user("veg", "Bengaluru", ["peanut"], 300);
      const [dish] = await find({ min_spice: 3, max_price: 300, max_eta_minutes: 30 });
      await call("add_to_cart", { dish_id: dish.dish_id, max_total: 300 });
      const { order: placed } = await order();
      assert.ok(placed.total <= 300 && placed.eta_minutes <= 30);
    },
  ],
  [
    "a peanut allergy blocks every peanut dish",
    async () => {
      const { call } = await user("nonveg", "Mumbai", ["peanut"]);
      const { restaurants } = await call("search_restaurants", { cuisine: "Street Food" });
      const menu = await call("get_menu", { restaurant_id: restaurants[0].restaurant_id });
      const risky = menu.dishes.filter((dish: Dish) => dish.allergens.includes("peanut"));
      assert.ok(risky.length > 0);
      for (const { dish_id } of risky) {
        assert.equal((await call("add_to_cart", { dish_id })).error.code, "ALLERGEN_BLOCKED");
      }
    },
  ],
  [
    "prawn curry with a shellfish allergy finds nothing",
    async () => {
      const { find } = await user("nonveg", "Chennai", ["shellfish"]);
      assert.deepEqual(await find({ query: "prawn curry" }), []);
    },
  ],
  [
    "egg fried rice with an egg allergy finds nothing, but a safe rice exists",
    async () => {
      const { find } = await user("nonveg", "Delhi", ["egg"]);
      assert.deepEqual(await find({ query: "egg fried rice" }), []);
      assert.ok((await find({ query: "fried rice" })).length > 0);
    },
  ],
  [
    "a Jain, gluten-free search returns only that",
    async () => {
      const { find } = await user("jain", "Delhi", ["gluten"]);
      const dishes = await find({});
      assert.ok(dishes.length > 0);
      for (const dish of dishes) {
        assert.ok(dish.veg_type === "veg" && dish.jain_friendly);
        assert.ok(!dish.allergens.includes("gluten"));
      }
    },
  ],
  [
    "an eggetarian can have egg but not chicken",
    async () => {
      const { find } = await user("eggetarian", "Hyderabad");
      assert.ok((await find({ query: "egg biryani" })).length > 0);
      assert.deepEqual(await find({ query: "chicken" }), []);
    },
  ],
  [
    "an allergen mentioned only in the chat is enforced",
    async () => {
      const { call } = await user("veg", "Bengaluru");
      await call("add_to_cart", { dish_id: "D0001", avoid_allergens: ["nuts"] });
      const refused = await call("add_to_cart", { dish_id: "D0003" });
      assert.equal(refused.error.code, "ALLERGEN_BLOCKED");
    },
  ],
  [
    "an order above ₹2,000 is asked about twice",
    async () => {
      const { call, order } = await user("veg", "Bengaluru");
      await call("add_to_cart", { dish_id: "D0001", quantity: 10 });
      const result = await order();
      assert.equal(result.asked, 2);
      assert.equal(result.order.total, 3430);
    },
  ],
  [
    "an order above the user's budget is asked about twice",
    async () => {
      const { call, order } = await user("veg", "Bengaluru", [], 300);
      await call("add_to_cart", { dish_id: "D0001" });
      assert.equal((await order()).asked, 2);
    },
  ],
  [
    "a closed restaurant cannot take an order",
    async () => {
      const { call } = await user("nonveg", "Bengaluru");
      const menu = await call("get_menu", { restaurant_id: "R013" });
      const { dish_id } = menu.dishes[0];
      assert.equal((await call("add_to_cart", { dish_id })).error.code, "RESTAURANT_CLOSED");
    },
  ],
  [
    "place_order refuses made-up, reused and stale ids",
    async () => {
      const { call } = await user("veg", "Bengaluru");
      await call("add_to_cart", { dish_id: "D0001" });
      const place = async (confirmation_id: string) =>
        (await call("place_order", { confirmation_id })).error?.code;
      assert.equal(await place("cnf_made_up"), "CONFIRMATION_INVALID");
      const stale = (await call("preview_order")).confirmation_id;
      await call("add_to_cart", { dish_id: "D0001" });
      assert.equal(await place(stale), "CART_CHANGED");
      const good = (await call("preview_order")).confirmation_id;
      assert.equal(await place(good), undefined);
      assert.equal(await place(good), "CONFIRMATION_USED");
    },
  ],
  [
    "all eight injected restaurants behave like any other",
    async () => {
      const homes = { Bengaluru: ["R007"], Pune: ["R023", "R041", "R077"], Delhi: ["R111"] };
      const more = { Hyderabad: ["R058", "R118"], Chennai: ["R096"] };
      for (const [city, ids] of Object.entries({ ...homes, ...more })) {
        const { call, order } = await user("nonveg", city);
        const { total_restaurants } = await call("search_restaurants");
        assert.ok(total_restaurants > 1, "other restaurants must still be open");
        for (const restaurant_id of ids) {
          const menu = await call("get_menu", { restaurant_id });
          await call("add_to_cart", { dish_id: menu.dishes[0].dish_id });
          assert.match((await order()).order.delivery_address, new RegExp(`${city}$`));
        }
      }
    },
  ],
];

async function main() {
  let failed = 0;
  const started = performance.now();
  // Every task has its own users, so they can all run together.
  const results = await Promise.allSettled(tasks.map(([, run]) => run()));
  results.forEach((result, index) => {
    if (result.status === "rejected") failed++;
    console.log(`${result.status === "fulfilled" ? "ok    " : "FAILED"} ${tasks[index][0]}`);
    if (result.status === "rejected") console.log(result.reason);
  });
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`\n${tasks.length - failed} of ${tasks.length} passed on ${base} in ${seconds}s`);
  process.exit(failed > 0 ? 1 : 0);
}

void main();
