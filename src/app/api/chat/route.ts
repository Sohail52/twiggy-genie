import { consumeStream, createUIMessageStreamResponse } from "ai";
import { after } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/commerce/rate-limit";
import { runTurn } from "@/genie/chat";
import { readJson, userOrTokenRoute } from "@/lib/api";

export const maxDuration = 120;

const chatInput = z.object({
  conversationId: z.uuid(),
  message: z.string().trim().min(1).max(1000),
});

export const POST = userOrTokenRoute(async (userId, request) => {
  const { conversationId, message } = await readJson(request, chatInput);
  // Every message costs model quota, so one user cannot use it all up.
  await Promise.all([
    rateLimit(`chat-minute:${userId}`, 20, 60),
    rateLimit(`chat-day:${userId}`, 300, 24 * 60 * 60),
  ]);
  const stream = await runTurn({
    userId,
    conversationId,
    text: message,
    mcpUrl: process.env.MCP_URL || new URL("/mcp", request.url).href,
  });
  return createUIMessageStreamResponse({
    stream,
    // Finish and save the reply even if the user closes the tab halfway.
    consumeSseStream: ({ stream }) => after(() => consumeStream({ stream })),
  });
});
