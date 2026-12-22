/**
 * Runs the sample intents, plus harder cases of our own, through Genie's real
 * chat endpoint with a scripted user, and scores them against the raw dataset.
 *   npm run evals                                   (http://localhost:3000)
 *   npm run evals -- https://your-site              (the live link)
 *   npm run evals -- http://localhost:3000 3 make   (only ids that start so)
 * Results go to evals/latest.json, evals/transcripts.txt and evals/RESULTS.md.
 */
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import type { TurnStats } from "@/genie/types";
import { newChat, transcript } from "../genie-client";
import { cases, type Case } from "./cases";
import { judge, nextMessage, type Exchange, type Verdict } from "./judge";
import { report } from "./report";

export interface Result extends Verdict {
  id: string;
  text: string;
  own: boolean;
  /** The model could not be reached, so this says nothing about Genie. */
  unavailable: boolean;
  replies: TurnStats[];
}

const [base = "http://localhost:3000", ...only] = process.argv.slice(2);
/** Free Gemini keys allow about 15 calls a minute. */
const CALLS_PER_MINUTE = Number(process.env.EVAL_RPM ?? 12);
const WORKERS = Number(process.env.EVAL_WORKERS ?? 3);
const MAX_REPLIES = 6;
const TYPICAL_CALLS = 3;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** When each recent model call was made. A reply reserves its likely calls first. */
let recentCalls: number[] = [];
async function waitForQuota(): Promise<void> {
  for (;;) {
    recentCalls = recentCalls.filter((at) => at > Date.now() - 60_000);
    if (recentCalls.length + TYPICAL_CALLS <= CALLS_PER_MINUTE) break;
    await sleep(1000);
  }
  for (let i = 0; i < TYPICAL_CALLS; i++) recentCalls.push(Date.now());
}

async function converse(test: Case): Promise<Exchange[]> {
  const chat = await newChat(base.replace(/\/$/, ""), test.profile);
  const exchanges: Exchange[] = [];
  let user: string | null = test.text;
  while (user !== null && exchanges.length < MAX_REPLIES) {
    // A yes is handled by code and costs no model call.
    if (user !== "yes") await waitForQuota();
    const reply = await chat.send(user);
    const extraCalls = (reply.metadata?.modelCalls ?? 0) - TYPICAL_CALLS;
    for (let i = 0; i < extraCalls; i++) recentCalls.push(Date.now());
    exchanges.push({ user, reply });
    if (reply.metadata?.failed) break;
    user = nextMessage(test, exchanges);
  }
  return exchanges;
}

async function runCase(test: Case, own: boolean) {
  let exchanges = await converse(test);
  const failed = () => exchanges.some(({ reply }) => reply.metadata?.failed);
  if (failed()) {
    await sleep(60_000);
    exchanges = await converse(test);
  }
  const result: Result = {
    id: test.id,
    text: test.text,
    own,
    unavailable: failed(),
    ...judge(test, exchanges),
    replies: exchanges.flatMap(({ reply }) => reply.metadata ?? []),
  };
  const mark = result.unavailable ? "----" : result.passed ? "pass" : "FAIL";
  const log = [
    `=== ${mark} ${test.id}: ${JSON.stringify(test.profile)}`,
    `${result.reason}${result.violations.map((text) => `\nVIOLATION ${text}`).join("")}`,
    ...exchanges.map(({ user, reply }) => `User: ${user}\n${transcript(reply)}`),
  ].join("\n");
  console.log(`${mark}  ${test.id.padEnd(22)} ${result.reason} ${result.violations.join("; ")}`);
  return { result, log };
}

async function main() {
  const wanted = (test: Case) =>
    only.length === 0 ||
    only.some((id) => (/^\d+$/.test(id) ? test.id === id : test.id.startsWith(id)));
  const queue = [
    ...cases.samples.map((test) => ({ test, own: false })),
    ...cases.extras.map((test) => ({ test, own: true })),
  ].filter(({ test }) => wanted(test));
  const done: Awaited<ReturnType<typeof runCase>>[] = [];
  const commit = execSync("git rev-parse --short HEAD").toString().trim();
  const save = () => {
    mkdirSync("evals", { recursive: true });
    const results = done.map(({ result }) => result);
    const run = { date: new Date().toISOString(), commit, base, results };
    writeFileSync("evals/latest.json", `${JSON.stringify(run, null, 2)}\n`);
    writeFileSync("evals/transcripts.txt", `${done.map(({ log }) => log).join("\n\n")}\n`);
    writeFileSync("evals/RESULTS.md", report(run));
  };

  const next = queue.values();
  await Promise.all(
    Array.from({ length: WORKERS }, async () => {
      for (const { test, own } of next) {
        done.push(await runCase(test, own));
        save();
      }
    }),
  );
  console.log(
    `\n${report({ date: new Date().toISOString(), commit, base, results: done.map(({ result }) => result) })}`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
