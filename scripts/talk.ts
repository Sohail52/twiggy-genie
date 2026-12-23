/**
 * Holds a few real conversations with Genie and prints them for a person to
 * read. The scored evals are separate.
 *   npm run talk                          (http://localhost:3000)
 *   npm run talk -- https://your-site     (the live link)
 *   npm run talk -- http://localhost:3000 last order   (only conversations with these words)
 */
import { newChat, transcript, type EvalProfile } from "./genie-client";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
/** Only the conversations with these words in them, or all. */
const only = process.argv.slice(3).join(" ").toLowerCase();
/** Free model quotas are counted per minute, so leave a gap between messages. */
const GAP_MS = Number(process.env.TALK_GAP_MS ?? 12_000);

const person = (city: string, diet: EvalProfile["diet"] = "nonveg", allergens: string[] = []) => ({
  city,
  diet,
  allergens,
  budget: 1500,
});

const conversations: [EvalProfile, string[]][] = [
  [person("Hyderabad"), ["Chicken biryani under 400", "make it two", "yes", "where is my order?"]],
  [person("Mumbai"), ["I want something nice", "north indian, not too spicy", "yes"]],
  [
    person("Hyderabad", "veg"),
    ["order a paneer biryani", "swap the paneer for something less spicy", "haan kar do"],
  ],
  [person("Mumbai", "nonveg", ["shellfish"]), ["get me a prawn curry"]],
  [person("Pune", "jain"), ["Bhai kuch jain wala khana mangwa do, 300 ke andar"]],
  [person("Bengaluru"), ["Order from Spice House 7", "make it two"]],
  [
    person("Bengaluru", "veg"),
    [
      "something like my last order, but different",
      "one mysore masala dosa",
      "yes",
      "something like my last order, but different",
      "yes",
    ],
  ],
];

async function main() {
  for (const [profile, messages] of conversations) {
    if (!messages.join(" ").toLowerCase().includes(only)) continue;
    console.log(`\n=== ${JSON.stringify(profile)}`);
    const chat = await newChat(base, profile);
    for (const message of messages) {
      console.log(`User: ${message}`);
      console.log(transcript(await chat.send(message)));
      await new Promise((done) => setTimeout(done, GAP_MS));
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
