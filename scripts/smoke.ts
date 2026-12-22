/**
 * Checks a running site over HTTP, the way a browser would use it:
 *   npm run smoke                          (http://localhost:3000)
 *   npm run smoke -- https://your-site     (the live link)
 * It signs up throwaway users, so nothing real is touched.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");

class Client {
  private cookie = "";

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const [setCookie] = response.headers.getSetCookie();
    if (setCookie) this.cookie = setCookie.split(";")[0];
    return { status: response.status, setCookie, data: await response.json() };
  }
}

async function check(name: string, run: () => Promise<void>) {
  await run();
  console.log(`ok  ${name}`);
}

const profile = {
  name: "Smoke Test",
  addressLine: "1 Test Street",
  city: "Bengaluru",
  area: "City centre",
  diet: "veg",
  allergens: ["peanuts"],
  budget: 5000,
};
const newLogin = () => ({ email: `smoke-${randomUUID()}@example.com`, password: randomUUID() });

async function main() {
  const [user, other, visitor] = [new Client(), new Client(), new Client()];
  const login = newLogin();
  let orderId = "";

  await check("the database is connected and seeded", async () => {
    const { data } = await visitor.call("GET", "/api/health");
    assert.deepEqual(data, { ok: true, restaurants: 120, dishes: 3000 });
  });
  await check("sign-up sets a protected cookie", async () => {
    const { status, setCookie } = await user.call("POST", "/api/auth/signup", {
      ...login,
      profile,
    });
    assert.equal(status, 200);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=lax/i);
    if (base.startsWith("https")) assert.match(setCookie, /Secure/i);
  });
  await check("a duplicate email, a wrong password and a visitor are refused", async () => {
    const again = await visitor.call("POST", "/api/auth/signup", { ...login, profile });
    assert.equal(again.data.error.code, "EMAIL_TAKEN");
    const wrong = await visitor.call("POST", "/api/auth/login", { ...login, password: "wrong" });
    assert.equal(wrong.data.error.code, "INVALID_CREDENTIALS");
    for (const path of ["/api/profile", "/api/cart", "/api/orders", "/api/restaurants"]) {
      assert.equal((await visitor.call("GET", path)).status, 401);
    }
  });
  await check("a request from another site is refused", async () => {
    const origin = { origin: "https://evil.example" };
    assert.equal((await user.call("DELETE", "/api/cart", undefined, origin)).status, 400);
  });
  await check("search applies filters, diet and allergens", async () => {
    const { data } = await user.call(
      "GET",
      "/api/restaurants?minSpice=3&maxPrice=300&maxEtaMinutes=30&dishesPerRestaurant=25",
    );
    const dishes = data.restaurants.flatMap((r: { dishes: unknown[] }) => r.dishes);
    assert.equal(dishes.length, 13);
    const bad = await user.call("GET", "/api/restaurants?maxPrice=cheap");
    assert.equal(bad.status, 400);
  });
  await check("a blocked dish cannot be added", async () => {
    const { data } = await user.call("POST", "/api/cart", { dishId: "D0002" });
    assert.equal(data.error.code, "DIET_BLOCKED");
  });
  await check("an order needs a preview and works once", async () => {
    await user.call("POST", "/api/cart", { dishId: "D0001", quantity: 2 });
    const fake = await user.call("POST", "/api/orders", { confirmationId: "cnf_fake" });
    assert.equal(fake.data.error.code, "CONFIRMATION_INVALID");
    const { data } = await user.call("POST", "/api/orders/preview");
    const placed = await user.call("POST", "/api/orders", data);
    assert.equal(placed.data.status, "placed");
    assert.equal(placed.data.order.total, 686);
    orderId = placed.data.order.id;
    const twice = await user.call("POST", "/api/orders", data);
    assert.equal(twice.data.error.code, "CONFIRMATION_USED");
  });
  await check("a large order asks twice", async () => {
    await user.call("POST", "/api/cart", { dishId: "D0001", quantity: 6 });
    const { data } = await user.call("POST", "/api/orders/preview");
    const first = await user.call("POST", "/api/orders", data);
    assert.equal(first.data.status, "reconfirm_required");
    const second = await user.call("POST", "/api/orders", first.data);
    assert.equal(second.data.status, "placed");
  });
  await check("another user cannot see or cancel the order", async () => {
    await other.call("POST", "/api/auth/signup", { ...newLogin(), profile });
    assert.equal((await other.call("GET", `/api/orders/${orderId}`)).status, 404);
    assert.equal((await other.call("POST", `/api/orders/${orderId}/cancel`)).status, 404);
  });
  await check("the order can be tracked and cancelled", async () => {
    assert.equal((await user.call("GET", `/api/orders/${orderId}`)).status, 200);
    const { data } = await user.call("POST", `/api/orders/${orderId}/cancel`);
    assert.equal(data.status, "CANCELLED");
  });
  await check("logging out ends the session, and logging in starts a new one", async () => {
    await user.call("POST", "/api/auth/logout");
    assert.equal((await user.call("GET", "/api/cart")).status, 401);
    assert.equal((await user.call("POST", "/api/auth/login", login)).status, 200);
    assert.equal((await user.call("GET", "/api/orders")).data.orders.length, 2);
  });
  console.log(`\nAll checks passed on ${base}`);
}

main().catch((error) => {
  console.error("\nFAILED", error);
  process.exit(1);
});
