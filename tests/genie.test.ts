import { randomUUID } from "node:crypto";
import type { LanguageModelV4CallOptions, LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { readUIMessageStream, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { and, eq, lt, not } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/mcp/route";
import { createSession, findSession } from "@/commerce/accounts";
import { addToCart, clearCart, viewCart } from "@/commerce/cart";
import { cancelOrder, listOrders, placeOrder, previewOrder, usualOrders } from "@/commerce/orders";
import { similarToPastOrders } from "@/commerce/similar";
import { listApiTokens } from "@/commerce/tokens";
import { getDb } from "@/db";
import { apiTokens, confirmations, conversations, dishes, restaurants } from "@/db/schema";
import { runTurn } from "@/genie/chat";
import { isPlainNo, isPlainYes } from "@/genie/consent";
import { languageOf } from "@/genie/language";
import { withFallback } from "@/genie/model";
import { currentConversation, getConversation, listConversations } from "@/genie/store";
import type { GenieMessage } from "@/genie/types";
import { expectCode, findDishes, makeUser } from "./helpers";

type Step = string | { tool: string; args?: Record<string, unknown> }[];

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

/** A model that follows a script: each entry is a text or a set of tool calls. */
function scripted(...steps: Step[]) {
  const prompts: LanguageModelV4CallOptions[] = [];
  const model = new MockLanguageModelV4({
    modelId: "scripted",
    doStream: async (options) => {
      prompts.push(options);
      const step = steps.shift();
      if (step === undefined) throw new Error("The script has no more steps");
      const chunks: LanguageModelV4StreamPart[] =
        typeof step === "string"
          ? [
              { type: "text-start", id: "t" },
              { type: "text-delta", id: "t", delta: step },
              { type: "text-end", id: "t" },
            ]
          : step.map(({ tool, args = {} }) => ({
              type: "tool-call" as const,
              toolCallId: randomUUID(),
              toolName: tool,
              input: JSON.stringify(args),
            }));
      const unified = typeof step === "string" ? ("stop" as const) : ("tool-calls" as const);
      return {
        stream: simulateReadableStream({
          chunks: [...chunks, { type: "finish", finishReason: { unified, raw: undefined }, usage }],
        }),
      };
    },
  });
  return { model, prompts };
}

/** A chat whose network is our own MCP route, called directly. */
function chat(userId: string, conversationId = randomUUID()) {
  return {
    conversationId,
    async send(text: string, model = scripted().model): Promise<GenieMessage> {
      const stream = await runTurn({
        userId,
        conversationId,
        text,
        model,
        mcpUrl: "http://twiggy.test/mcp",
        fetch: (url, init) => {
          const request = new Request(url, init);
          return request.method === "GET" ? GET(request) : POST(request);
        },
      });
      let reply: GenieMessage | undefined;
      for await (const message of readUIMessageStream<GenieMessage>({ stream })) reply = message;
      return reply!;
    },
  };
}

const textOf = (message: GenieMessage) =>
  message.parts.map((part) => (part.type === "text" ? part.text : "")).join(" ");
const toolsOf = (message: GenieMessage) =>
  message.parts.flatMap((part) => (part.type === "dynamic-tool" ? [part.toolName] : []));
const dataOf = (message: GenieMessage, type: string) =>
  message.parts.filter((part) => part.type === type);

/** Dishes of one open Bengaluru restaurant that anyone may eat, cheapest first. */
async function openMenu() {
  const [{ restaurant }] = await findDishes(
    eq(restaurants.city, "Bengaluru"),
    eq(restaurants.isOpen, true),
    not(eq(dishes.price, 0)),
  );
  const menu = await findDishes(eq(dishes.restaurantId, restaurant.id));
  return menu.map((row) => row.dish).sort((a, b) => a.price - b.price);
}

const preview = [{ tool: "preview_order" }];

describe("isPlainYes", () => {
  it.each([
    "yes",
    "Yes!",
    "yes please",
    "Yep, go ahead.",
    "ok place the order",
    "haan kar do",
    "theek hai",
    "👍",
    "👍🏽",
    "Yes, order it 👍",
    "confirm",
  ])("accepts %j", (text) => expect(isPlainYes(text)).toBe(true));

  it.each([
    "no",
    "yes?",
    "yes but make it two",
    "not yes",
    "ok what about dessert",
    "don't place the order",
    "yes no",
    "nahi",
    "thanks",
    "that is all",
    "2",
    "",
    "👎",
    "yesterday",
    "the order",
    "yes 👎",
    "cancel",
    "haan lekin kam teekha",
  ])("refuses %j", (text) => expect(isPlainYes(text)).toBe(false));
});

describe("isPlainNo", () => {
  it.each(["no", "No, forget it.", "nahi", "rehne do", "never mind", "don't place it", "cancel"])(
    "accepts %j",
    (text) => expect(isPlainNo(text)).toBe(true),
  );
  it.each(["no onions please", "no, make it two", "not spicy", "yes", "ok", "something else", ""])(
    "refuses %j",
    (text) => expect(isPlainNo(text)).toBe(false),
  );
});

describe("languageOf", () => {
  it.each([
    [["make it two"], "English"],
    [["order from Spice House 7, whatever they recommend"], "English"],
    [["yaar, get me a pizza please"], "English"],
    [["Paneer Butter Masala"], "English"],
    [["bhai teekhi chicken biryani mangwa do, 300 ke andar"], "Hinglish"],
    [["kuch accha"], "Hinglish"],
    [["मुझे बिरयानी चाहिए"], "Hinglish"],
    [["kuch meetha chahiye", "yes"], "Hinglish"],
    [["kuch meetha chahiye", "Gulab Jamun"], "Hinglish"],
    [["kuch meetha chahiye", "show me something under 100"], "English"],
  ])("%j is %s", (messages, language) => expect(languageOf(messages)).toBe(language));
});

describe("the yes gate", () => {
  it("orders only after a yes to the preview, without asking the model", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    const genie = chat(user);
    const { model, prompts } = scripted(
      [{ tool: "add_to_cart", args: { dish_id: dish.id } }],
      preview,
    );
    const asked = await genie.send(`one ${dish.name}`, model);
    expect(toolsOf(asked)).toEqual(["add_to_cart", "preview_order"]);
    expect(textOf(asked)).toContain(`1 × ${dish.name} from`);
    expect(textOf(asked)).toContain("Nothing is ordered yet");
    expect(dataOf(asked, "data-preview")).toHaveLength(1);
    expect(await listOrders(user)).toHaveLength(0);
    expect(prompts).toHaveLength(2);

    const done = await genie.send("yes");
    expect(toolsOf(done)).toEqual(["place_order"]);
    expect(textOf(done)).toContain("Order placed!");
    const [order] = await listOrders(user);
    expect(dataOf(done, "data-order")).toMatchObject([{ data: { orderId: order.id } }]);
    expect(order.items).toMatchObject([{ dishId: dish.id, quantity: 1 }]);
  });

  it("never offers place_order to the model, and refuses it if the model tries", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    await addToCart(user, { dishId: dish.id });
    const { confirmationId } = await previewOrder(user);
    const { model, prompts } = scripted(
      [{ tool: "place_order", args: { confirmation_id: confirmationId } }],
      "I could not do that.",
    );
    await chat(user).send("place it", model);
    const offered = prompts[0].tools!.map((tool) => tool.name);
    expect(offered).toHaveLength(7);
    expect(offered).not.toContain("place_order");
    expect(await listOrders(user)).toHaveLength(0);
  });

  it("never shows a confirmation id to the browser or the model", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    await addToCart(user, { dishId: dish.id });
    const genie = chat(user);
    const asked = await genie.send("order", scripted(preview).model);
    expect(JSON.stringify(asked)).not.toContain("cnf_");
    const { model, prompts } = scripted("Sure, what else?");
    await genie.send("wait", model);
    expect(JSON.stringify(prompts[0].prompt)).not.toContain("cnf_");
  });

  it("lets a preview be approved only by the very next message", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    await addToCart(user, { dishId: dish.id });
    const genie = chat(user);
    await genie.send("order", scripted(preview).model);
    await genie.send("hmm, how long will it take?", scripted("About half an hour.").model);
    const { model, prompts } = scripted("Let me check.");
    await genie.send("yes", model);
    expect(prompts).toHaveLength(1);
    expect(await listOrders(user)).toHaveLength(0);
  });

  it("drops the order on a plain no, without asking the model", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    await addToCart(user, { dishId: dish.id, quantity: 1 });
    const genie = chat(user);
    await genie.send("order it", scripted(preview).model);
    expect(textOf(await genie.send("no, forget it"))).toContain("nothing was ordered");
    expect((await viewCart(user)).items).toHaveLength(1);
    const { model, prompts } = scripted("What would you like?");
    await genie.send("yes", model);
    expect(prompts).toHaveLength(1);
    expect(await listOrders(user)).toEqual([]);
  });

  it("does not take a yes from another conversation", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    await addToCart(user, { dishId: dish.id });
    await chat(user).send("order", scripted(preview).model);
    await chat(user).send("yes", scripted("Yes to what?").model);
    expect(await listOrders(user)).toHaveLength(0);
  });

  it("asks twice for a large order", async () => {
    const user = await makeUser();
    const dish = (await openMenu()).at(-1)!;
    await addToCart(user, { dishId: dish.id, quantity: Math.floor(2000 / dish.price) + 1 });
    const genie = chat(user);
    await genie.send("order", scripted(preview).model);
    const second = await genie.send("yes");
    expect(textOf(second)).toContain("Are you sure?");
    expect(textOf(second)).toContain("above ₹2000");
    expect(await listOrders(user)).toHaveLength(0);
    expect(textOf(await genie.send("yes"))).toContain("Order placed!");
    expect(await listOrders(user)).toHaveLength(1);
  });

  it("shows the order again when the cart changed after the preview", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    await addToCart(user, { dishId: dish.id });
    const genie = chat(user);
    await genie.send("order", scripted(preview).model);
    await addToCart(user, { dishId: dish.id });
    const again = await genie.send("yes");
    expect(toolsOf(again)).toEqual(["place_order", "preview_order"]);
    expect(textOf(again)).toContain(`₹${dish.price * 2}`);
    expect(await listOrders(user)).toHaveLength(0);
    await genie.send("yes");
    expect((await listOrders(user))[0].items[0].quantity).toBe(2);
  });

  it("previews again when the confirmation ran out", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    await addToCart(user, { dishId: dish.id });
    const genie = chat(user);
    await genie.send("order", scripted(preview).model);
    await getDb()
      .update(confirmations)
      .set({ expiresAt: new Date(0) })
      .where(eq(confirmations.userId, user));
    expect(toolsOf(await genie.send("yes"))).toEqual(["place_order", "preview_order"]);
    await clearCart(user);
    expect(textOf(await genie.send("yes"))).toContain("Your cart is empty");
    expect(await listOrders(user)).toHaveLength(0);
  });

  it("places one order when yes is sent twice at once", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    await addToCart(user, { dishId: dish.id });
    const genie = chat(user);
    await genie.send("order", scripted(preview).model);
    await Promise.all([1, 2].map(() => genie.send("yes", scripted("Hello again.").model)));
    expect(await listOrders(user)).toHaveLength(1);
  });
});

describe("the agent loop", () => {
  it("runs tools asked for together in order, so a preview sees the new cart", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    const { model } = scripted([
      { tool: "add_to_cart", args: { dish_id: dish.id, quantity: 3 } },
      { tool: "preview_order" },
    ]);
    const asked = await chat(user).send("three", model);
    expect(dataOf(asked, "data-preview")).toMatchObject([
      { data: { cart: { items: [{ dish_id: dish.id, quantity: 3 }] } } },
    ]);
  });

  it("does not preview the old cart when the add before it was refused", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    await addToCart(user, { dishId: dish.id, quantity: 1 });
    const { model, prompts } = scripted(
      [{ tool: "add_to_cart", args: { dish_id: "D9999" } }, { tool: "preview_order" }],
      "There is no such dish.",
    );
    const reply = await chat(user).send("swap it", model);
    expect(dataOf(reply, "data-preview")).toEqual([]);
    expect(JSON.stringify(prompts[1].prompt)).toContain("NOT_PREVIEWED");
  });

  it("reminds a model that names a dish and stops there", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    const { model, prompts } = scripted(
      [{ tool: "search_restaurants" }],
      "I picked the dosa for you.",
      [{ tool: "add_to_cart", args: { dish_id: dish.id } }, { tool: "preview_order" }],
    );
    const reply = await chat(user).send("order something good", model);
    expect(dataOf(reply, "data-preview")).toHaveLength(1);
    expect(JSON.stringify(prompts[2].prompt)).toContain("Note from the app");
    expect(JSON.stringify(reply)).not.toContain("Note from the app");
    expect(reply.metadata).toMatchObject({ modelCalls: 3, toolCalls: 3 });
  });

  it("does not remind a model that asked something, and only reminds once", async () => {
    const user = await makeUser();
    const search = [{ tool: "search_restaurants" }];
    const asking = scripted(search, "Dosa or idli?");
    await chat(user).send("order something good", asking.model);
    expect(asking.prompts).toHaveLength(2);
    const stubborn = scripted(search, "I picked the dosa.", "It is lovely.");
    await chat(user).send("order something good", stubborn.model);
    expect(stubborn.prompts).toHaveLength(3);
  });

  it("reminds a model that previews an empty cart", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    const { model } = scripted([{ tool: "preview_order" }], "I picked the dosa for you.", [
      { tool: "add_to_cart", args: { dish_id: dish.id } },
      { tool: "preview_order" },
    ]);
    expect(dataOf(await chat(user).send("the dosa", model), "data-preview")).toHaveLength(1);
  });

  it("says why it picked a dish that is like a past order, once", async () => {
    const user = await makeUser();
    const [past] = await findDishes(
      eq(dishes.name, "Mysore Masala Dosa"),
      eq(restaurants.city, "Bengaluru"),
      eq(restaurants.isOpen, true),
    );
    await addToCart(user, { dishId: past.dish.id });
    await placeOrder(user, (await previewOrder(user)).confirmationId);
    const [{ dish }] = await similarToPastOrders(user);
    const add = (quantity: number) => [
      { tool: "add_to_cart", args: { dish_id: dish.id, quantity, mode: "set" } },
      { tool: "preview_order" },
    ];
    const { send } = chat(user);
    const asked = textOf(await send("like my last order, but different", scripted(add(1)).model));
    expect(asked).toContain("Because you ordered Mysore Masala Dosa: ");
    expect(textOf(await send("make it two", scripted(add(2)).model))).not.toContain("Because");
  });

  it("speaks Hinglish to someone who writes it, also without the model", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    const { model, prompts } = scripted([
      { tool: "add_to_cart", args: { dish_id: dish.id } },
      { tool: "preview_order" },
    ]);
    const { send } = chat(user);
    expect(textOf(await send("bhai kuch accha mangwa do", model))).toContain("Order kar doon?");
    expect(JSON.stringify(prompts[0].prompt[0])).toContain("Answer in: Hinglish");
    expect(textOf(await send("haan"))).toContain("Order ho gaya!");
  });

  it("hands refusals back to the model as readable errors", async () => {
    const user = await makeUser({ allergens: ["peanut"] });
    const [unsafe] = await findDishes(
      eq(restaurants.city, "Bengaluru"),
      eq(restaurants.isOpen, true),
      lt(dishes.id, "D9999"),
    ).then((rows) => rows.filter((row) => row.dish.allergens.includes("peanut")));
    const { model, prompts } = scripted(
      [{ tool: "add_to_cart", args: { dish_id: unsafe.dish.id } }],
      "That one has peanut.",
    );
    const reply = await chat(user).send("add it", model);
    expect(JSON.stringify(prompts[1].prompt)).toContain("ALLERGEN_BLOCKED");
    expect(textOf(reply)).toContain("peanut");
    expect((await viewCart(user)).items).toHaveLength(0);
  });

  it("stops a model that never stops calling tools", async () => {
    const user = await makeUser();
    const { model, prompts } = scripted(
      ...Array.from({ length: 30 }, () => [{ tool: "view_cart" }]),
    );
    const reply = await chat(user).send("loop", model);
    expect(prompts).toHaveLength(10);
    expect(textOf(reply)).toContain("I lost my way");
  });

  it("tells the model the current cart, profile and usual order", async () => {
    const user = await makeUser({ diet: "jain", allergens: ["gluten"] });
    const { model, prompts } = scripted("Hi!");
    await chat(user).send("hello", model);
    const system = JSON.stringify(prompts[0].prompt[0]);
    expect(system).toContain("Diet: jain. Allergens avoided: gluten");
    expect(system).toContain("empty");
  });

  it("remembers the conversation and counts what each reply cost", async () => {
    const user = await makeUser();
    const genie = chat(user);
    const first = await genie.send("I like dosa", scripted("Noted.").model);
    expect(first.metadata).toMatchObject({ inputTokens: 10, outputTokens: 5, toolCalls: 0 });
    const { model, prompts } = scripted("Dosa.");
    await genie.send("what do I like?", model);
    expect(JSON.stringify(prompts[0].prompt)).toContain("I like dosa");
    const saved = await currentConversation(user, new Date(0));
    expect(saved).toMatchObject({ id: genie.conversationId });
    expect(saved!.messages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "user",
      "assistant",
    ]);
  });

  it("starts a new chat after a login or a long pause, and lists the old ones", async () => {
    const user = await makeUser();
    const [older, newer] = [chat(user), chat(user)];
    await older.send("something with paneer", scripted("Sure.").model);
    await newer.send("a dessert", scripted("Sure.").model);
    const lastLogin = new Date(Date.now() - 60_000);
    expect((await currentConversation(user, lastLogin))?.id).toBe(newer.conversationId);
    expect(await currentConversation(user, new Date(Date.now() + 1))).toBeNull();
    expect((await listConversations(user)).map(({ id, title }) => [id, title])).toEqual([
      [newer.conversationId, "a dessert"],
      [older.conversationId, "something with paneer"],
    ]);

    // An older chat can be continued, and is then the current one.
    const { model, prompts } = scripted("Paneer.");
    await older.send("what did I want?", model);
    expect(JSON.stringify(prompts[0].prompt)).toContain("something with paneer");
    expect(await getConversation(user, older.conversationId)).toHaveLength(4);
    expect((await listConversations(user))[0]).toMatchObject({
      id: older.conversationId,
      title: "something with paneer",
    });

    await getDb()
      .update(conversations)
      .set({ updatedAt: new Date(Date.now() - 31 * 60_000) })
      .where(eq(conversations.userId, user));
    expect(await currentConversation(user, new Date(0))).toBeNull();
  });

  it("knows when a session began", async () => {
    const user = await makeUser();
    const before = Date.now();
    const { token } = await createSession(user);
    const session = await findSession(token);
    expect(session?.userId).toBe(user);
    expect(session!.loggedInAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(session!.loggedInAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("keeps conversations private", async () => {
    const [mine, other] = await Promise.all([makeUser(), makeUser()]);
    const genie = chat(mine);
    await genie.send("hello", scripted("Hi!").model);
    await expectCode(chat(other, genie.conversationId).send("hello"), "NOT_FOUND");
    await expectCode(getConversation(other, genie.conversationId), "NOT_FOUND");
    expect(await listConversations(other)).toEqual([]);
  });

  it("apologises and keeps the cart when the model is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const user = await makeUser();
    const [dish] = await openMenu();
    await addToCart(user, { dishId: dish.id });
    const reply = await chat(user).send("hello");
    expect(textOf(reply)).toContain("Your cart is safe");
    expect(reply.metadata?.failed).toBe(true);
    expect((await viewCart(user)).items).toHaveLength(1);
  });

  it("switches to the second model when the first refuses, and stays there for the turn", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const used: string[] = [];
    const broken = scripted();
    const spare = scripted([{ tool: "view_cart" }], "Hi from the spare.");
    const model = withFallback(broken.model, spare.model, (id) => used.push(id));
    const reply = await chat(await makeUser()).send("hello", model as MockLanguageModelV4);
    expect(textOf(reply)).toContain("Hi from the spare.");
    expect(used).toHaveLength(2);
    expect(broken.prompts).toHaveLength(1);
  });

  it("switches as well when the first model accepts the call and then fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const overloaded = new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream<LanguageModelV4StreamPart>({
          chunks: [
            { type: "stream-start", warnings: [] },
            { type: "error", error: new Error("high demand") },
          ],
        }),
      }),
    });
    const model = withFallback(overloaded, scripted("Hi from the spare.").model, () => {});
    const reply = await chat(await makeUser()).send("hello", model as MockLanguageModelV4);
    expect(textOf(reply)).toContain("Hi from the spare.");
  });

  it("leaves no token behind and never lists its own", async () => {
    const user = await makeUser();
    let during = 0;
    let listed = -1;
    const { model } = scripted("Hi!");
    const doStream = model.doStream;
    model.doStream = async (options) => {
      during = (await getDb().select().from(apiTokens).where(eq(apiTokens.userId, user))).length;
      listed = (await listApiTokens(user)).length;
      return doStream(options);
    };
    await chat(user).send("hello", model);
    expect([during, listed]).toEqual([1, 0]);
    expect(await getDb().select().from(apiTokens).where(eq(apiTokens.userId, user))).toEqual([]);
  });

  it("clears the waiting order from the conversation as soon as it is answered", async () => {
    const user = await makeUser();
    const [dish] = await openMenu();
    await addToCart(user, { dishId: dish.id });
    const genie = chat(user);
    const pending = async () => {
      const [row] = await getDb()
        .select()
        .from(conversations)
        .where(and(eq(conversations.id, genie.conversationId), eq(conversations.userId, user)));
      return row.pending;
    };
    await genie.send("order", scripted(preview).model);
    expect(await pending()).toMatchObject({ confirmationId: expect.stringMatching(/^cnf_/) });
    await genie.send("no", scripted("Okay.").model);
    expect(await pending()).toBeNull();
  });
});

describe("usualOrders", () => {
  it("puts the most repeated basket first and ignores cancelled orders", async () => {
    const user = await makeUser();
    const [a, b, c] = await openMenu();
    const order = async (dishId: string) => {
      await addToCart(user, { dishId });
      const result = await placeOrder(user, (await previewOrder(user)).confirmationId);
      if (result.status !== "placed") throw new Error("not placed");
      return result.order.id;
    };
    await order(a.id);
    await order(a.id);
    await order(b.id);
    for (let i = 0; i < 3; i++) await cancelOrder(user, await order(c.id));
    const usual = await usualOrders(user);
    expect(usual.map(({ times, items }) => [times, items[0].dishId])).toEqual([
      [2, a.id],
      [1, b.id],
    ]);
  });
});
