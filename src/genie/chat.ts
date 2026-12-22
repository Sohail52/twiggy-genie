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
import { isPlainYes } from "./consent";
import { instructionsFor } from "./instructions";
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

const BUSY =
  "Sorry, I can't think straight right now because my AI model is busy. Your cart is safe. Please try again in a minute.";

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
function askForYes(writer: Writer, { cart, reasons }: PreviewCard): void {
  say(
    writer,
    reasons
      ? `${reasons.join(" ")} Are you sure? Say yes once more to place it.`
      : `${orderLine(cart)}, ₹${cart.total}. Nothing is ordered yet. Shall I place this order?`,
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
): Promise<PreviewCard | null> {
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
    say(
      writer,
      result.error.code === "CART_CHANGED"
        ? "Something in the order changed after I showed it to you, so please check it again."
        : "That took a while, so I checked the order again.",
    );
    return { confirmationId: again.confirmation_id, cart: again.cart };
  }
  const { order, reconfirm } = result;
  if (order) {
    say(
      writer,
      `Order placed! ${order.restaurant} is on it. ₹${order.total}, about ${order.eta_minutes} minutes. You can follow it right here.`,
    );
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
 * handled by code alone. Everything else goes to the model, which can fill the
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
  const onOutput = (name: string, output: ToolOutput, ms: number) => {
    stats.toolCalls++;
    stats.toolMs += ms;
    if (isToolError(output)) return;
    if (name === "preview_order") {
      const { confirmation_id: confirmationId, cart } = output as Preview;
      next = { confirmationId, cart };
      previewed = true;
    }
  };

  const confirmed = waiting !== null && isPlainYes(text) ? waiting : null;
  const instructions = confirmed ? null : instructionsFor(userId, waiting !== null);
  // Read while the tools connect. A failure is reported where it is awaited.
  instructions?.catch(() => {});

  async function askModel(writer: Writer, tools: TwiggyTools): Promise<void> {
    const input = { instructions: (await instructions)!, messages: await modelHistory(history) };
    const askedAt = Date.now();
    const result = streamText({
      model: model ?? genieModel((modelId) => (stats.model = modelId)),
      ...input,
      tools: tools.forModel,
      stopWhen: [isStepCount(MAX_STEPS), () => previewed],
      maxRetries: 1,
      providerOptions: { google: { thinkingConfig: { thinkingLevel: thinkingLevel() } } },
      onError: ({ error }) => console.error("Model call failed:", String(error)),
    });
    let spoke = false;
    for await (const chunk of toUIMessageStream<typeof tools.forModel, GenieMessage>({
      stream: result.stream,
      sendStart: false,
      sendFinish: false,
      sendReasoning: false,
    })) {
      if (chunk.type === "error") {
        stats.failed = true;
        continue;
      }
      if (chunk.type === "text-delta" && chunk.delta.trim()) spoke = true;
      writer.write(chunk);
      // "Where is my order?" brings back the live tracker.
      if (chunk.type === "tool-output-available" && !isToolError(chunk.output)) {
        const { order_id: orderId } = chunk.output as Partial<Order>;
        if (orderId) writer.write({ type: "data-order", data: { orderId } });
      }
    }
    // Tools run while the model's turn is over, so the rest was the model.
    stats.modelMs = Date.now() - askedAt - stats.toolMs;
    if (stats.failed) {
      say(writer, BUSY);
      return;
    }
    stats.modelCalls = (await result.steps).length;
    const usage = await result.usage;
    stats.inputTokens = usage.inputTokens ?? 0;
    stats.outputTokens = usage.outputTokens ?? 0;
    if (!spoke && !previewed) {
      say(writer, "Sorry, I lost my way there. Could you say that in a different way?");
    }
  }

  return createUIMessageStream<GenieMessage>({
    originalMessages: history,
    generateId,
    execute: async ({ writer }) => {
      writer.write({ type: "start" });
      try {
        await withTurnToken(userId, (token) =>
          withTwiggyTools({ url: mcpUrl, token, fetch }, onOutput, async (tools) => {
            if (confirmed) next = await placeConfirmed(writer, tools, confirmed);
            else await askModel(writer, tools);
            if (!next) return;
            // Saved before the user sees the question, so a fast yes finds it.
            await savePending(conversationId, next);
            askForYes(writer, next);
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
