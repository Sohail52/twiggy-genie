import { google } from "@ai-sdk/google";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { wrapLanguageModel } from "ai";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_FALLBACK = "gemini-3.1-flash-lite";

/**
 * A model that hands a call to a second one when the first is overloaded or
 * out of quota. `onUse` reports which model answered.
 */
export function withFallback(
  primary: LanguageModelV4,
  fallback: LanguageModelV4,
  onUse: (modelId: string) => void,
): LanguageModelV4 {
  // Once it has failed, do not wait for it again on the next step of this turn.
  let primaryDown = false;
  return wrapLanguageModel({
    model: primary,
    middleware: {
      specificationVersion: "v4",
      wrapStream: async ({ doStream, params }) => {
        if (!primaryDown) {
          try {
            const result = await doStream();
            onUse(primary.modelId);
            return result;
          } catch (error) {
            if (params.abortSignal?.aborted) throw error;
            console.warn(`${primary.modelId} failed, trying ${fallback.modelId}:`, String(error));
            primaryDown = true;
          }
        }
        const result = await fallback.doStream(params);
        onUse(fallback.modelId);
        return result;
      },
    },
  });
}

export function genieModel(onUse: (modelId: string) => void): LanguageModelV4 {
  return withFallback(
    google(process.env.LLM_MODEL || DEFAULT_MODEL),
    google(process.env.LLM_FALLBACK_MODEL || DEFAULT_FALLBACK),
    onUse,
  );
}

const LEVELS = ["minimal", "low", "medium", "high"] as const;

/** In our evals more thinking cost more and passed no more. The rules are in code, so little is needed. */
export function thinkingLevel(): (typeof LEVELS)[number] {
  return LEVELS.find((level) => level === process.env.LLM_THINKING_LEVEL) ?? "minimal";
}
