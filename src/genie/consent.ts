const YES = new Set(
  (
    "yes yeah yep yup ya yess sure ok okay confirm confirmed approved absolutely definitely " +
    "haan han haa ha hanji haanji bilkul chalega pakka"
  ).split(" "),
);

const YES_PHRASES = [
  "go ahead",
  "do it",
  "order it",
  "place it",
  "place order",
  "place the order",
  "place my order",
  "place this order",
  "kar do",
  "kardo",
  "kar dijiye",
  "theek hai",
  "thik hai",
  "sounds good",
  "looks good",
];

/** Words that may go with a yes without changing what it means. */
const FILLER = new Set(
  (
    "please pls plz it that this the my order now go ahead do place just i am im sure is " +
    "correct right good great perfect ji bhai yaar sab theek thik hai kar do kardo dijiye " +
    "sounds looks all fine thanks thank you genie"
  ).split(" "),
);

/**
 * Whether a message is a plain yes to the order just shown.
 *
 * It is strict on purpose. Every word must be a known one, so "yes but make it
 * two", "yes?" and "ok what about dessert" all count as no. A missed yes costs
 * one more question; a wrong yes costs the user money.
 */
export function isPlainYes(message: string): boolean {
  if (message.includes("?")) return false;
  if (/^(?:\p{Emoji_Modifier}|\s|👍|✅)+$/u.test(message) && /👍|✅/u.test(message)) return true;
  const words = message
    .toLowerCase()
    .replace(/👍|✅|\p{Emoji_Modifier}/gu, " ")
    .replace(/[.,!]+/g, " ")
    .trim()
    .split(/\s+/);
  if (words.length > 10 || !words.every((word) => YES.has(word) || FILLER.has(word))) return false;
  const text = ` ${words.join(" ")} `;
  return (
    words.some((word) => YES.has(word)) ||
    YES_PHRASES.some((phrase) => text.includes(` ${phrase} `))
  );
}
