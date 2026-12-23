import { and, desc, eq, gt, sql } from "drizzle-orm";
import { CommerceError } from "@/commerce/errors";
import { getDb } from "@/db";
import { conversations, messages } from "@/db/schema";
import type { GenieMessage, PreviewCard } from "./types";

const HISTORY_LIMIT = 40;
/** After this long without a message, opening Genie starts a new chat. */
const RESUME_MS = 30 * 60 * 1000;
const LISTED_CHATS = 100;

async function loadMessages(conversationId: string): Promise<GenieMessage[]> {
  const rows = await getDb()
    .select({ content: messages.content })
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(desc(messages.id))
    .limit(HISTORY_LIMIT);
  return rows.map((row) => row.content).reverse();
}

/**
 * The conversation to go on with when the user opens Genie, or null for a new chat.
 *
 * Only one from this login counts, so logging in always starts fresh. Within a login it
 * survives a visit to another page or a reload, so an order waiting for a yes is not lost.
 */
export async function currentConversation(userId: string, loggedInAt: Date) {
  const since = new Date(Math.max(loggedInAt.getTime(), Date.now() - RESUME_MS));
  const [latest] = await getDb()
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.userId, userId), gt(conversations.updatedAt, since)))
    .orderBy(desc(conversations.updatedAt))
    .limit(1);
  return latest ? { id: latest.id, messages: await loadMessages(latest.id) } : null;
}

export interface ChatSummary {
  id: string;
  /** The first thing the user said in it. */
  title: string;
  updatedAt: Date;
}

/** The user's chats for the history list, newest first. */
export async function listConversations(userId: string): Promise<ChatSummary[]> {
  const db = getDb();
  const first = db
    .select({ title: sql<string>`left(${messages.content} #>> '{parts,0,text}', 80)`.as("title") })
    .from(messages)
    .where(eq(messages.conversationId, conversations.id))
    .orderBy(messages.id)
    .limit(1)
    .as("first");
  return db
    .select({ id: conversations.id, title: first.title, updatedAt: conversations.updatedAt })
    .from(conversations)
    .innerJoinLateral(first, sql`true`)
    .where(eq(conversations.userId, userId))
    .orderBy(desc(conversations.updatedAt))
    .limit(LISTED_CHATS);
}

/** One of the user's own chats, to read and continue. */
export async function getConversation(userId: string, id: string): Promise<GenieMessage[]> {
  const [own] = await getDb()
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)));
  if (!own) throw new CommerceError("NOT_FOUND", "Conversation not found.");
  return loadMessages(id);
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
