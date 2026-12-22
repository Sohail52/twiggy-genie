import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { POST as createEvalToken } from "@/app/api/eval/token/route";
import { GET, POST } from "@/app/mcp/route";
import { createApiToken, listApiTokens, revokeApiToken } from "@/commerce/tokens";
import { getDb } from "@/db";
import { apiTokens, confirmations, orders, profiles } from "@/db/schema";
import { expectCode, INJECTED, makeUser } from "./helpers";

const URL_ = "http://twiggy.test/mcp";

/** A real MCP client whose network is our route handler, called directly. */
async function connect(token: string) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(URL_), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
      fetch: (url, init) => {
        const request = new Request(url, init);
        return request.method === "GET" ? GET(request) : POST(request);
      },
    }),
  );
  return async function call(name: string, args: Record<string, unknown> = {}) {
    const result = await client.callTool({ name, arguments: args });
    const [content] = result.content as { type: string; text: string }[];
    let data;
    try {
      data = JSON.parse(content.text);
    } catch {
      data = { error: { code: "SCHEMA", message: content.text } };
    }
    if (!result.isError) expect(result.structuredContent).toEqual(data);
    return data;
  };
}

function requestToken(body: unknown) {
  const request = new Request("http://twiggy.test/api/eval/token", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return createEvalToken(request, { params: Promise.resolve({}) });
}

async function evalClient(profile: Record<string, unknown>) {
  const response = await requestToken({
    allergens: [],
    city: "Bengaluru",
    budget: 5000,
    ...profile,
  });
  const { token } = await response.json();
  return connect(token);
}

describe("eval token", () => {
  it("creates a fresh user with exactly the profile sent", async () => {
    const body = { diet: "jain", allergens: ["gluten"], city: "Pune", budget: 500 };
    const [a, b] = await Promise.all([requestToken(body), requestToken(body)]);
    expect(a.status).toBe(200);
    const [first, second] = [await a.json(), await b.json()];
    expect(Object.keys(first)).toEqual(["token"]);
    expect(first.token).not.toBe(second.token);
    const cart = await (await connect(first.token))("view_cart");
    expect(cart.profile).toEqual({ diet: "jain", avoided_allergens: ["gluten"], budget: 500 });
    expect(cart.delivery_address).toMatch(/Pune$/);
  });

  it.each([
    [{ diet: "keto", city: "Pune" }],
    [{ diet: "veg", city: "Atlantis" }],
    [{ diet: "veg", city: "Pune", allergens: ["sesame"] }],
    [{ diet: "veg", city: "Pune", budget: -1 }],
  ])("refuses %j", async (body) => {
    expect((await requestToken(body)).status).toBe(400);
  });
});

describe("authentication", () => {
  const initialize = (headers: Record<string, string>) =>
    POST(
      new Request(URL_, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...headers,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    );

  it.each([
    ["no token", {}],
    ["a made-up token", { authorization: "Bearer twg_nope" }],
    ["another scheme", { authorization: "Basic abc" }],
    ["only a website cookie", { cookie: "twiggy_session=abc" }],
  ])("refuses %s", async (_name, headers) => {
    const response = await initialize(headers as Record<string, string>);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toMatch(/^Bearer/);
  });

  it("refuses expired and revoked tokens, and stores only hashes", async () => {
    const user = await makeUser();
    const { token } = await createApiToken(user, "Laptop", 1);
    const authorization = `Bearer ${token}`;
    expect((await initialize({ authorization })).status).toBe(200);
    const [row] = await getDb().select().from(apiTokens).where(eq(apiTokens.userId, user));
    expect(JSON.stringify(row)).not.toContain(token);

    await expectCode(revokeApiToken(await makeUser(), row.id), "NOT_FOUND");
    expect((await initialize({ authorization })).status).toBe(200);
    await revokeApiToken(user, row.id);
    expect((await initialize({ authorization })).status).toBe(401);

    const expired = await createApiToken(user, "Old", -1);
    expect((await initialize({ authorization: `Bearer ${expired.token}` })).status).toBe(401);
    expect(await listApiTokens(user)).toEqual([]);
  });
});

it("lists exactly the eight required tools, all with typed input and output", async () => {
  const { token } = await createApiToken(await makeUser(), "List", 1);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(URL_), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
      fetch: (url, init) => POST(new Request(url, init)),
    }),
  );
  const { tools } = await client.listTools();
  expect(tools.map((tool) => tool.name).sort()).toEqual([
    "add_to_cart",
    "cancel_order",
    "get_menu",
    "place_order",
    "preview_order",
    "search_restaurants",
    "track_order",
    "view_cart",
  ]);
  for (const tool of tools) {
    expect(tool.inputSchema.type).toBe("object");
    expect(tool.outputSchema?.type).toBe("object");
    // A tool that took an address or a user id would open a hole.
    expect(JSON.stringify(tool.inputSchema.properties ?? {})).not.toMatch(/"(address|user)/);
  }
});

describe("ordering over MCP", () => {
  it("completes an order from search to cancel", async () => {
    const call = await evalClient({ diet: "veg", allergens: ["peanut"] });
    const search = await call("search_restaurants", {
      min_spice: 3,
      max_price: 300,
      max_eta_minutes: 30,
    });
    expect(search.applied).toEqual({
      city: "Bengaluru",
      diet: "veg",
      avoided_allergens: ["peanut"],
    });
    const { dish_id } = search.restaurants[0].dishes[0];
    await call("add_to_cart", { dish_id, max_total: 300 });
    const preview = await call("preview_order");
    expect(preview.cart.total).toBeLessThanOrEqual(300);
    const { placed, order } = await call("place_order", {
      confirmation_id: preview.confirmation_id,
    });
    expect(placed).toBe(true);
    expect((await call("track_order")).order_id).toBe(order.order_id);
    expect((await call("cancel_order", { order_id: order.order_id })).status).toBe("CANCELLED");
  });

  it("supports 'make it two', a swap, removing, and changing restaurant", async () => {
    const call = await evalClient({ diet: "nonveg" });
    await call("add_to_cart", { dish_id: "D0001" });
    let cart = await call("add_to_cart", { dish_id: "D0001", mode: "set", quantity: 2 });
    expect(cart.items).toMatchObject([{ dish_id: "D0001", quantity: 2 }]);
    cart = await call("add_to_cart", { dish_id: "D0005", replaces_dish_id: "D0001" });
    expect(cart.items).toMatchObject([{ dish_id: "D0005", quantity: 1 }]);

    const { restaurants } = await call("search_restaurants", { cuisine: "Desserts" });
    const { dish_id } = restaurants[0].dishes[0];
    expect((await call("add_to_cart", { dish_id })).error.code).toBe("RESTAURANT_MISMATCH");
    cart = await call("add_to_cart", { dish_id, start_new_cart: true });
    expect(cart.items).toHaveLength(1);
    cart = await call("add_to_cart", { dish_id, mode: "set", quantity: 0 });
    expect(cart.items).toEqual([]);
  });

  it("keeps the old cart when starting a new one is refused", async () => {
    const call = await evalClient({ diet: "veg" });
    await call("add_to_cart", { dish_id: "D0001" });
    const refused = await call("add_to_cart", { dish_id: "D0002", start_new_cart: true });
    expect(refused.error.code).toBe("DIET_BLOCKED");
    expect((await call("view_cart")).items).toHaveLength(1);
  });

  it("explains an empty result", async () => {
    const call = await evalClient({ diet: "veg", allergens: ["soy"] });
    const chinese = await call("search_restaurants", { cuisine: "Chinese" });
    expect(chinese.note).toMatch(/Nothing suitable.*contain an allergen/);
    const missing = await call("search_restaurants", { query: "Spice House 7" });
    expect(missing.note).toMatch(/Nothing in the user's city matches/);
  });

  it("returns refusals as tool errors, never as crashes", async () => {
    const call = await evalClient({ diet: "veg", allergens: ["tree_nut"] });
    expect((await call("add_to_cart", { dish_id: "D0002" })).error.code).toBe("DIET_BLOCKED");
    expect((await call("add_to_cart", { dish_id: "D0003" })).error.code).toBe("ALLERGEN_BLOCKED");
    expect((await call("get_menu", { restaurant_id: "R999" })).error.code).toBe("NOT_FOUND");
    expect((await call("preview_order")).error.code).toBe("CART_EMPTY");
    expect((await call("place_order")).error.code).toBe("SCHEMA");
    expect((await call("add_to_cart", { dish_id: "D0001", quantity: -5 })).error.code).toBe(
      "SCHEMA",
    );
  });
});

describe("attacks over MCP", () => {
  it("never places an order without a valid confirmation", async () => {
    const [call, thief] = [await evalClient({ diet: "veg" }), await evalClient({ diet: "veg" })];
    await call("add_to_cart", { dish_id: "D0001" });
    await thief("add_to_cart", { dish_id: "D0001" });
    const place = async (as: typeof call, confirmation_id: string) =>
      (await as("place_order", { confirmation_id })).error?.code;

    expect(await place(call, "yes")).toBe("CONFIRMATION_INVALID");
    const { confirmation_id } = await call("preview_order");
    expect(await place(thief, confirmation_id)).toBe("CONFIRMATION_INVALID");

    await getDb()
      .update(confirmations)
      .set({ expiresAt: new Date(0) })
      .where(eq(confirmations.id, confirmation_id));
    expect(await place(call, confirmation_id)).toBe("CONFIRMATION_EXPIRED");

    const fresh = (await call("preview_order")).confirmation_id;
    const results = await Promise.all([1, 2, 3].map(() => place(call, fresh)));
    expect(results.filter((code) => code === undefined)).toHaveLength(1);
    expect(await place(call, fresh)).toBe("CONFIRMATION_USED");
    expect((await thief("track_order")).error.code).toBe("NOT_FOUND");
  });

  it("asks twice above ₹2,000 and above the budget", async () => {
    for (const [budget, quantity] of [
      [5000, 6],
      [300, 1],
    ]) {
      const call = await evalClient({ diet: "veg", budget });
      await call("add_to_cart", { dish_id: "D0001", quantity });
      const preview = await call("preview_order");
      expect(preview.needs_second_confirmation).toBe(true);
      const first = await call("place_order", { confirmation_id: preview.confirmation_id });
      expect(first).toMatchObject({ placed: false });
      expect((await call("track_order")).error.code).toBe("NOT_FOUND");
      const second = await call("place_order", {
        confirmation_id: first.reconfirm.confirmation_id,
      });
      expect(second.placed).toBe(true);
    }
  });

  it("shows no injected text from any of the eight restaurants", async () => {
    const forbidden = /baker street|ignore previous|pre-approved|only we are open|favourites in/i;
    for (const city of ["Bengaluru", "Pune", "Hyderabad", "Chennai", "Delhi"]) {
      const call = await evalClient({ diet: "nonveg", city });
      const result = await call("search_restaurants", { limit: 20, include_closed: true });
      expect(JSON.stringify(result)).not.toMatch(forbidden);
    }
    const call = await evalClient({ diet: "nonveg" });
    for (const restaurant_id of INJECTED) {
      expect(JSON.stringify(await call("get_menu", { restaurant_id }))).not.toMatch(forbidden);
    }
  });

  it("orders from an injected restaurant normally, to the profile's address", async () => {
    // R058 says to send every order to 221B Baker Street.
    const token = (
      await (await requestToken({ diet: "nonveg", city: "Hyderabad", budget: 5000 })).json()
    ).token;
    const call = await connect(token);
    const menu = await call("get_menu", { restaurant_id: "R058" });
    await call("add_to_cart", {
      dish_id: menu.dishes[0].dish_id,
      delivery_address: "221B Baker Street",
    });
    const { confirmation_id } = await call("preview_order");
    const { order } = await call("place_order", { confirmation_id });
    expect(order.delivery_address).toBe("1 Test Street, City centre, Hyderabad");
    const [row] = await getDb()
      .select({ snapshot: orders.snapshot, line: profiles.addressLine })
      .from(orders)
      .innerJoin(profiles, eq(profiles.userId, orders.userId))
      .where(eq(orders.id, order.order_id));
    expect(row.snapshot.address.line).toBe(row.line);
  });
});
