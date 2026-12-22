import { and, desc, eq } from "drizzle-orm";
import { CommerceError } from "@/commerce/errors";
import { getDb } from "@/db";
import { conversations, messages } from "@/db/schema";
import type { GenieMessage, PreviewCard } from "./types";

const HISTORY_LIMIT = 40;

async function loadMessages(conversationId: string): Promise<GenieMessage[]> {
  const rows = await getDb()
    .select({ content: messages.content })
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(desc(messages.id))
    .limit(HISTORY_LIMIT);
  return rows.map((row) => row.content).reverse();
}

/** The conversation to show when the user opens the chat. */
export async function latestConversation(userId: string) {
  const [latest] = await getDb()
    .select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.userId, userId))
    .orderBy(desc(conversations.updatedAt))
    .limit(1);
  return latest ? { id: latest.id, messages: await loadMessages(latest.id) } : null;
}

/**
 * Adds the user's message and takes out the order that was waiting for a yes.
 *
 * Taking it out here, in one locked step, is what limits a preview to the very
 * next message: whatever the user wrote, it is gone afterwards.
 */
export async function beginTurn(userId: string, conversationId: string, message: GenieMessage) {
  const pending = await getDb().transaction(async (tx) => {
    await tx.insert(conversations).values({ id: conversationId, userId }).onConflictDoNothing();
    const [conversation] = await tx
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
      .for("update");
    if (!conversation) throw new CommerceError("NOT_FOUND", "Conversation not found.");
    await tx
      .update(conversations)
      .set({ pending: null, updatedAt: new Date() })
      .where(eq(conversations.id, conversationId));
    await tx.insert(messages).values({ conversationId, content: message });
    return conversation.pending;
  });
  return { pending, history: await loadMessages(conversationId) };
}

/** Remembers the order that the user is about to be asked about. */
export async function savePending(conversationId: string, pending: PreviewCard): Promise<void> {
  await getDb().update(conversations).set({ pending }).where(eq(conversations.id, conversationId));
}

export async function saveReply(conversationId: string, message: GenieMessage): Promise<void> {
  await getDb().insert(messages).values({ conversationId, content: message });
}
