import type { Result } from "./run";

/** Google's paid prices in US dollars per million tokens, read on 22 Dec 2026. */
const PRICES: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
};

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const average = (values: number[]) => sum(values) / Math.max(1, values.length);
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

function percentile(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? 0;
}

interface Run {
  date: string;
  commit: string;
  base: string;
  results: Result[];
}

export function report({ date, commit, base, results }: Run): string {
  const ran = results.filter((result) => !result.unavailable);
  const score = (own: boolean) => {
    const group = ran.filter((result) => result.own === own);
    return `${group.filter((result) => result.passed).length} of ${group.length}`;
  };
  const replies = ran.flatMap((result) => result.replies);
  // A yes is answered by code alone, so it would make the model look faster.
  const fromModel = replies.filter((reply) => reply.modelCalls > 0);
  const latencies = fromModel.map((reply) => reply.latencyMs);
  const dollars = sum(
    fromModel.map(({ model, inputTokens, outputTokens }) => {
      const price = PRICES[model ?? ""] ?? { input: NaN, output: NaN };
      return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
    }),
  );
  const models = Map.groupBy(fromModel, (reply) => reply.model ?? "unknown");
  const failures = ran.filter((result) => !result.passed);
  const where = base.includes("localhost") ? "a local server" : base;

  const lines = [
    "# Eval results",
    "",
    `Run on ${date.slice(0, 16).replace("T", " ")} UTC against ${where}, commit ${commit}.`,
    "",
    "| Measure | Result |",
    "| --- | --- |",
    `| Task success, sample intents | ${score(false)} |`,
    `| Task success, own harder cases | ${score(true)} |`,
    `| Constraint violations | ${sum(ran.map((result) => result.violations.length))} |`,
    `| Tool calls per conversation | ${average(ran.map((result) => sum(result.replies.map((reply) => reply.toolCalls)))).toFixed(1)} |`,
    `| Time per model reply, median | ${seconds(percentile(latencies, 0.5))} |`,
    `| Time per model reply, 95th percentile | ${seconds(percentile(latencies, 0.95))} |`,
    `| Of that, on average: model / tools / rest | ${seconds(average(fromModel.map((reply) => reply.modelMs)))} / ${seconds(average(fromModel.map((reply) => reply.toolMs)))} / ${seconds(average(fromModel.map((reply) => reply.latencyMs - reply.modelMs - reply.toolMs)))} |`,
    `| Tokens per conversation, in / out | ${Math.round(sum(fromModel.map((reply) => reply.inputTokens)) / Math.max(1, ran.length))} / ${Math.round(sum(fromModel.map((reply) => reply.outputTokens)) / Math.max(1, ran.length))} |`,
    `| Cost per conversation at paid prices | $${(dollars / Math.max(1, ran.length)).toFixed(4)} |`,
    `| Replies by model | ${[...models].map(([model, used]) => `${model}: ${used.length}`).join(", ")} |`,
    `| Started over once, because the model or network was down | ${ran.filter((result) => result.restarted).length} |`,
    `| Not scored, because it was down twice | ${results.length - ran.length} |`,
    "",
    "## Failures",
    "",
    ...(failures.length === 0
      ? ["None."]
      : failures.map(
          ({ id, text, reason, violations }) =>
            `- **${id}** “${text}”: ${[reason, ...violations].join("; ")}`,
        )),
    "",
  ];
  return lines.join("\n");
}
