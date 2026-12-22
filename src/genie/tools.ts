import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import { dynamicTool, type ToolSet } from "ai";

export interface ToolError {
  error: { code: string; message: string };
}
export type ToolOutput<T = Record<string, unknown>> = T | ToolError;

export const isToolError = (output: unknown): output is ToolError =>
  typeof output === "object" && output !== null && "error" in output;

/** The plain data inside an MCP result: the answer, or `{ error }`. */
function unwrap(result: unknown): ToolOutput {
  const { structuredContent, content } = result as {
    structuredContent?: Record<string, unknown>;
    content?: { type: string; text?: string }[];
  };
  if (structuredContent) return structuredContent;
  const text = content?.find((part) => part.type === "text")?.text ?? "";
  try {
    const parsed: unknown = JSON.parse(text);
    if (isToolError(parsed)) return parsed;
  } catch {
    // Not our own error format: the MCP library refused the arguments.
  }
  return { error: { code: "INVALID_INPUT", message: text || "The tool gave no answer." } };
}

/** Confirmation ids stay on the server: neither the model nor the browser gets one. */
export function withoutIds(output: ToolOutput): ToolOutput {
  return JSON.parse(
    JSON.stringify(output, (key, value) => (key === "confirmation_id" ? undefined : value)),
  );
}

export interface TwiggyTools {
  call(name: string, args: Record<string, unknown>): Promise<ToolOutput>;
  /** The tools the model may use. */
  forModel: ToolSet;
}

/** For a preview asked for together with an add_to_cart that then failed. */
const NOT_PREVIEWED: ToolError = {
  error: {
    code: "NOT_PREVIEWED",
    message:
      "add_to_cart was refused, so the cart is not what the user wants. Deal with that first.",
  },
};

/**
 * The tool list is the same for every user and only changes with a new
 * deployment, so it is fetched once per process and not for every message.
 */
let knownTools: Awaited<ReturnType<MCPClient["listTools"]>> | undefined;

/** Connects to our MCP server exactly as an outside assistant would. */
export async function withTwiggyTools<T>(
  options: { url: string; token: string; fetch?: typeof fetch },
  onOutput: (name: string, output: ToolOutput, ms: number) => void,
  run: (tools: TwiggyTools) => Promise<T>,
): Promise<T> {
  const client = await createMCPClient({
    transport: {
      type: "http",
      url: options.url,
      headers: { authorization: `Bearer ${options.token}` },
      redirect: "error",
      fetch: options.fetch,
    },
  });
  try {
    knownTools ??= await client.listTools();
    const tools = client.toolsFromDefinitions(knownTools);
    // Models may ask for several tools at once. Running them one by one, in the
    // order asked, means "add, then preview" can never preview the old cart.
    let last: Promise<unknown> = Promise.resolve();
    const inOrder = <R>(run: () => Promise<R>) => {
      const next = last.then(run);
      last = next.catch(() => {});
      return next;
    };
    const execute = async (name: string, args: unknown) => {
      const startedAt = Date.now();
      const output = unwrap(
        await tools[name].execute!(args, { toolCallId: name, messages: [], context: {} }),
      );
      onOutput(name, output, Date.now() - startedAt);
      return output;
    };

    // The step an add_to_cart was refused in. All calls of a step see the same messages.
    let refusedStep = -1;
    const forModel: ToolSet = {};
    for (const [name, { description, inputSchema }] of Object.entries(tools)) {
      // The model cannot place orders because it never gets the tool. Only
      // chat.ts calls it, after the user's own yes.
      if (name === "place_order") continue;
      forModel[name] = dynamicTool({
        description,
        inputSchema,
        execute: (args, { messages: { length: step } }) =>
          inOrder(async () => {
            if (name === "preview_order" && refusedStep === step) return NOT_PREVIEWED;
            const output = await execute(name, args);
            if (name === "add_to_cart" && isToolError(output)) refusedStep = step;
            return withoutIds(output);
          }),
      });
    }
    return await run({ call: (name, args) => inOrder(() => execute(name, args)), forModel });
  } finally {
    await client.close();
  }
}
