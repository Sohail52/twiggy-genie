import { randomUUID } from "node:crypto";
import { DefaultChatTransport, readUIMessageStream } from "ai";
import type { GenieMessage } from "@/genie/types";

export interface EvalProfile {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget: number;
}

/** A fresh user talking to Genie over HTTP, as the chat screen does. */
export async function newChat(base: string, profile: EvalProfile) {
  const response = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!response.ok) throw new Error(await response.text());
  const { token } = (await response.json()) as { token: string };
  const conversationId = randomUUID();
  const transport = new DefaultChatTransport<GenieMessage>({
    api: `${base}/api/chat`,
    headers: { authorization: `Bearer ${token}` },
    prepareSendMessagesRequest: ({ body }) => ({ body: { conversationId, ...body } }),
  });

  async function send(message: string): Promise<GenieMessage> {
    const stream = await transport.sendMessages({
      trigger: "submit-message",
      chatId: conversationId,
      messageId: undefined,
      messages: [],
      abortSignal: undefined,
      body: { message },
    });
    let reply: GenieMessage | undefined;
    for await (const snapshot of readUIMessageStream<GenieMessage>({ stream })) reply = snapshot;
    if (!reply) throw new Error("Genie sent no reply");
    return reply;
  }
  return { token, send };
}

/** A reply as readable lines: what was said, and each tool call with its result. */
export function transcript(reply: GenieMessage): string {
  const lines = reply.parts.flatMap((part) => {
    if (part.type === "text") return [`  Genie: ${part.text}`];
    if (part.type !== "dynamic-tool") return [];
    const output = JSON.stringify(part.state === "output-available" ? part.output : part.state);
    return [`  [${part.toolName}] ${JSON.stringify(part.input)} -> ${output.slice(0, 300)}`];
  });
  const stats = reply.metadata;
  if (stats) {
    lines.push(
      `  (${stats.model ?? "no model"}, ${stats.inputTokens} in, ${stats.outputTokens} out, ` +
        `${stats.toolCalls} tools, ${stats.latencyMs} ms, model ${stats.modelMs}, tools ${stats.toolMs}${stats.failed ? ", FAILED" : ""})`,
    );
  }
  return lines.join("\n");
}
