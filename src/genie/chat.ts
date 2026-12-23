import type { LanguageModelV4 } from "@ai-sdk/provider";
import {
  convertToModelMessages,
  createUIMessageStream,
  generateId,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessageStreamWriter,
} from "ai";
import type { z } from "zod";
import { withTurnToken } from "@/commerce/tokens";
import type { orderResult, placeResult, previewResult } from "@/mcp/schemas";
import { isPlainNo, isPlainYes } from "./consent";
import { instructionsFor } from "./instructions";
import { languageOf, LINES, type Language } from "./language";
import { genieModel, thinkingLevel } from "./model";
import { beginTurn, savePending, saveReply } from "./store";
import {
  isToolError,
  withoutIds,
  withTwiggyTools,
  type ToolOutput,
  type TwiggyTools,
} from "./tools";
import type { GenieMessage, PreviewCard, TurnStats } from "./types";

type Preview = z.output<typeof previewResult>;
type Placed = z.output<typeof placeResult>;
type Order = z.output<typeof orderResult>;
type Writer = UIMessageStreamWriter<GenieMessage>;

const MAX_STEPS = 10;
/** Older tool results are long and out of date, so the model only sees recent ones. */
const REPLIES_WITH_TOOLS = 2;

/** Sent to the model, never shown, when it talks about a dish but nothing came of it. */
const NOTHING_HAPPENED =
  "(Note from the app, not from the user: this reply ended without an order preview and without a " +
  "question. If the user wants a dish ordered, call add_to_cart and preview_order now and do not " +
  "repeat what you said. If something is missing, ask one short question. If the reply was already " +
  "complete, answer with an empty message.)";

export interface TurnOptions {
  userId: string;
  conversationId: string;
  text: string;
  mcpUrl: string;
  /** Replaced in tests. */
  model?: LanguageModelV4;
  fetch?: typeof fetch;
}

const toolName = (part: GenieMessage["parts"][number]) =>
  part.type === "dynamic-tool" ? part.toolName : null;

/** What the model gets to see of the conversation. */
async function modelHistory(history: GenieMessage[]) {
  const replies = history.filter((message) => message.role === "assistant");
  const recent = new Set(replies.slice(-REPLIES_WITH_TOOLS));
  const trimmed = history.map((message) => ({
    ...message,
    parts: message.parts.filter((part) => {
      const name = toolName(part);
      if (name === null) return true;
      // Previews and orders are told in words, so their results are not repeated.
      return recent.has(message) && name !== "preview_order" && name !== "place_order";
    }),
  }));
  return convertToModelMessages(
    trimmed.filter((message) =>
      message.parts.some((part) => part.type === "text" || part.type === "dynamic-tool"),
    ),
    { ignoreIncompleteToolCalls: true },
  );
}

function say(writer: Writer, text: string): void {
  const id = generateId();
  writer.write({ type: "text-start", id });
  writer.write({ type: "text-delta", id, delta: text });
  writer.write({ type: "text-end", id });
}

const orderLine = ({ items, restaurant }: PreviewCard["cart"]) =>
  `${items.map((item) => `${item.quantity} × ${item.name}`).join(", ")} from ${restaurant?.name}`;

/** Shows the order and asks for the yes. These words are ours, never the model's. */
function askForYes(writer: Writer, { cart, reasons }: PreviewCard, language: Language): void {
  const lines = LINES[language];
  say(
    writer,
    reasons ? lines.askAgain(cart.total, reasons) : lines.ask(orderLine(cart), cart.total),
  );
  writer.write({ type: "data-preview", data: { cart, reasons } });
}

/** Runs a tool without the model and shows it in the trace like any other call. */
async function runVisibly<T>(
  writer: Writer,
  tools: TwiggyTools,
  name: string,
  input: Record<string, unknown>,
  shownInput = input,
): Promise<ToolOutput<T>> {
  const toolCallId = generateId();
  writer.write({
    type: "tool-input-available",
    toolCallId,
    toolName: name,
    input: shownInput,
    dynamic: true,
  });
  const output = await tools.call(name, input);
  writer.write({
    type: "tool-output-available",
    toolCallId,
    output: withoutIds(output),
    dynamic: true,
  });
  return output as ToolOutput<T>;
}

/** The user said yes to a preview, so the server places it. No model is involved. */
async function placeConfirmed(
  writer: Writer,
  tools: TwiggyTools,
  approved: PreviewCard,
  language: Language,
): Promise<PreviewCard | null> {
  const lines = LINES[language];
  const result = await runVisibly<Placed>(
    writer,
    tools,
    "place_order",
    { confirmation_id: approved.confirmationId },
    {},
  );
  if (isToolError(result)) {
    if (!["CART_CHANGED", "CONFIRMATION_EXPIRED"].includes(result.error.code)) {
      say(writer, result.error.message);
      return null;
    }
    const again = await runVisibly<Preview>(writer, tools, "preview_order", {});
    if (isToolError(again)) {
      say(writer, `${result.error.message} ${again.error.message}`);
      return null;
    }
    say(writer, result.error.code === "CART_CHANGED" ? lines.cartChanged : lines.expired);
    return { confirmationId: again.confirmation_id, cart: again.cart };
  }
  const { order, reconfirm } = result;
  if (order) {
    say(writer, lines.placed(order.restaurant, order.total, order.eta_minutes));
    writer.write({ type: "data-order", data: { orderId: order.order_id } });
    return null;
  }
  return {
    confirmationId: reconfirm!.confirmation_id,
    cart: approved.cart,
    reasons: reconfirm!.reasons,
  };
}

/**
 * One turn: the user's message in, Genie's reply out as a stream.
 *
 * The two paths are kept apart on purpose. A plain yes to a waiting preview is
 * handled by code alone, and so is a plain no. Everything else goes to the model, which can fill the
 * cart and preview it but has no way to place an order.
 */
export async function runTurn({
  userId,
  conversationId,
  text,
  mcpUrl,
  model,
  fetch,
}: TurnOptions): Promise<ReadableStream> {
  const startedAt = Date.now();
  const userMessage: GenieMessage = {
    id: generateId(),
    role: "user",
    parts: [{ type: "text", text }],
  };
  const { pending: waiting, history } = await beginTurn(userId, conversationId, userMessage);

  const language = languageOf(
    history
      .filter(({ role }) => role === "user")
      .map(({ parts }) => parts.map((part) => (part.type === "text" ? part.text : "")).join(" ")),
  );

  const stats: TurnStats = {
    model: null,
    inputTokens: 0,
    outputTokens: 0,
    toolCalls: 0,
    latencyMs: 0,
    modelMs: 0,
    toolMs: 0,
    modelCalls: 0,
  };
  let next: PreviewCard | null = null;
  let previewed = false;
  /** A search found something or the cart changed, so an order is probably on its way. */
  let ordering = false;
  let searched = false;
  const onOutput = (name: string, output: ToolOutput, ms: number) => {
    stats.toolCalls++;
    stats.toolMs += ms;
    // A preview of an empty cart means the model forgot to fill it.
    if (name === "preview_order") ordering = true;
    if (name === "search_restaurants") searched = true;
    if (isToolError(output)) return;
    if (name === "add_to_cart") ordering = true;
    if (name === "search_restaurants" && Number(output.total_restaurants) > 0) ordering = true;
    if (name === "preview_order") {
      const { confirmation_id: confirmationId, cart } = output as Preview;
      next = { confirmationId, cart };
      previewed = true;
    }
  };

  const confirmed = waiting !== null && isPlainYes(text) ? waiting : null;
  const declined = waiting !== null && isPlainNo(text);
  const instructions =
    confirmed || declined ? null : instructionsFor(userId, waiting !== null, language);
  // Read while the tools connect. A failure is reported where it is awaited.
  instructions?.catch(() => {});

  async function askModel(writer: Writer, tools: TwiggyTools): Promise<void> {
    const { text: system, ideas } = (await instructions)!;
    let messages = await modelHistory(history);
    let said = "";
    const askedAt = Date.now();
    const chosenModel = model ?? genieModel((modelId) => (stats.model = modelId));

    /** One run of the loop. False when the model could not be reached. */
    const run = async (): Promise<boolean> => {
      const result = streamText({
        model: chosenModel,
        instructions: system,
        messages,
        tools: tools.forModel,
        stopWhen: [isStepCount(MAX_STEPS - stats.modelCalls), () => previewed],
        maxRetries: 1,
        providerOptions: { google: { thinkingConfig: { thinkingLevel: thinkingLevel() } } },
        onError: ({ error }) => console.error("Model call failed:", String(error)),
      });
      let failed = false;
      for await (const chunk of toUIMessageStream<typeof tools.forModel, GenieMessage>({
        stream: result.stream,
        sendStart: false,
        sendFinish: false,
        sendReasoning: false,
      })) {
        if (chunk.type === "error") {
          failed = true;
          continue;
        }
        if (chunk.type === "text-delta") said += chunk.delta;
        writer.write(chunk);
        // "Where is my order?" brings back the live tracker.
        if (chunk.type === "tool-output-available" && !isToolError(chunk.output)) {
          const { order_id: orderId } = chunk.output as Partial<Order>;
          if (orderId) writer.write({ type: "data-order", data: { orderId } });
        }
      }
      if (failed) return false;
      stats.modelCalls += (await result.steps).length;
      const usage = await result.usage;
      stats.inputTokens += usage.inputTokens ?? 0;
      stats.outputTokens += usage.outputTokens ?? 0;
      messages = [...messages, ...(await result.responseMessages)];
      return true;
    };

    let reached = await run();
    // Small models sometimes say "I picked the dosa" and stop there. One reminder
    // finishes the job. It is code that notices, so it does not depend on the prompt.
    const unfinished = ordering && !previewed && !said.includes("?");
    if (reached && unfinished && stats.modelCalls < MAX_STEPS) {
      messages.push({ role: "user", content: NOTHING_HAPPENED });
      // If only the reminder fails, what was already said still stands.
      reached = (await run()) || said.trim() !== "";
    }
    // Tools run while the model's turn is over, so the rest was the model.
    stats.modelMs = Date.now() - askedAt - stats.toolMs;
    // The model often left the reason out, so the app gives it.
    const ordered = new Set(next?.cart.items.map((item) => item.dish_id));
    const idea = searched ? undefined : ideas.find(({ dish }) => ordered.has(dish.id));
    if (idea) say(writer, LINES[language].because(idea));
    if (!reached) {
      stats.failed = true;
      say(writer, LINES[language].busy);
    } else if (!said.trim() && !previewed) {
      say(writer, "Sorry, I lost my way there. Could you say that in a different way?");
    }
  }

  return createUIMessageStream<GenieMessage>({
    originalMessages: history,
    generateId,
    execute: async ({ writer }) => {
      writer.write({ type: "start" });
      try {
        // Nothing to do: taking the order out of the conversation already dropped it.
        if (declined) say(writer, LINES[language].dropped);
        else
          await withTurnToken(userId, (token) =>
            withTwiggyTools({ url: mcpUrl, token, fetch }, onOutput, async (tools) => {
              if (confirmed) next = await placeConfirmed(writer, tools, confirmed, language);
              else await askModel(writer, tools);
              if (!next) return;
              // Saved before the user sees the question, so a fast yes finds it.
              await savePending(conversationId, next);
              askForYes(writer, next, language);
            }),
          );
      } catch (error) {
        console.error(error);
        stats.failed = true;
        say(writer, "Sorry, something went wrong on my side. Please try again.");
      }
      stats.latencyMs = Date.now() - startedAt;
      writer.write({ type: "finish", messageMetadata: stats });
    },
    onEnd: ({ responseMessage }) => saveReply(conversationId, responseMessage),
  });
}
