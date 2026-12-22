import type { UIMessage } from "ai";
import type { z } from "zod";
import type { previewResult } from "@/mcp/schemas";

/** An order waiting for the user's yes. */
export interface PreviewCard {
  confirmationId: string;
  cart: z.output<typeof previewResult>["cart"];
  /** Why a second yes is needed. Set only when this is the second question. */
  reasons?: string[];
}

export type GenieData = {
  /** The preview as shown to the user. The confirmation id stays on the server. */
  preview: Omit<PreviewCard, "confirmationId">;
  /** An order to track live inside the chat. */
  order: { orderId: string };
};

/** What one reply cost. The evals read this. */
export interface TurnStats {
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  toolCalls: number;
  /** The whole reply, and how much of it was spent waiting for the model and for the tools. */
  latencyMs: number;
  modelMs: number;
  toolMs: number;
  modelCalls: number;
  /** True when the model could not be reached. */
  failed?: boolean;
}

export type GenieMessage = UIMessage<TurnStats, GenieData>;
