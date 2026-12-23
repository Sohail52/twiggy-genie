import { difference, type SimilarDish } from "@/commerce/similar";
import { isPlainNo, isPlainYes } from "./consent";

export type Language = "English" | "Hinglish";

const HINGLISH = new Set(
  (
    "bhai yaar mujhe mujhko hume humein kuch kuchh khana khane khaana chahiye chaiye mangwa mangwao " +
    "mangao mangana manga karo karna kardo hai hain hoon hun nahi nahin nai haan haanji hanji ji " +
    "teekha teekhi tikha tikhi meetha accha acha achha acchi kya kaunsa kaun kitna kitne kitni wala " +
    "wali wale aur ka ki ke ko se mein bhi abhi jaldi theek thik bhook bhukh lagi dedo dijiye bolo " +
    "batao dikhao andar zyada jyada kam thoda sasta aaj raat liye chalega bilkul mera meri apna hoga " +
    "raha rahi sirf bina"
  ).split(" "),
);

const ENGLISH = new Set(
  (
    "the a an i im me my you your please for under want get give it make something anything what " +
    "which when where how is are in to with without not and or of from order some than that this " +
    "one two show find less more can could would"
  ).split(" "),
);

/**
 * The language to answer in, decided by code because the model sometimes slips
 * into Hindi with people who write English. A plain yes or no or a bare dish name
 * says nothing, so the message before it counts.
 */
export function languageOf(userMessages: string[]): Language {
  for (const message of userMessages.toReversed()) {
    if (isPlainYes(message) || isPlainNo(message)) continue;
    if (/\p{Script=Devanagari}/u.test(message)) return "Hinglish";
    const words = message.toLowerCase().match(/[a-z]+/g) ?? [];
    const hinglish = words.filter((word) => HINGLISH.has(word)).length;
    const english = words.filter((word) => ENGLISH.has(word)).length;
    if (hinglish > 0 && hinglish >= english) return "Hinglish";
    if (english > 0) return "English";
  }
  return "English";
}

interface Lines {
  because(match: SimilarDish): string;
  ask(order: string, total: number): string;
  askAgain(total: number, reasons: string[]): string;
  placed(restaurant: string, total: number, minutes: number): string;
  dropped: string;
  cartChanged: string;
  expired: string;
  busy: string;
}

/** Everything the server says itself, without the model. */
export const LINES: Record<Language, Lines> = {
  English: {
    because: (match) => `Because you ordered ${match.because.name}: ${difference(match)}.`,
    ask: (order, total) => `${order}, ₹${total}. Nothing is ordered yet. Shall I place this order?`,
    askAgain: (_total, reasons) =>
      `${reasons.join(" ")} Are you sure? Say yes once more to place it.`,
    placed: (restaurant, total, minutes) =>
      `Order placed! ${restaurant} is on it. ₹${total}, about ${minutes} minutes. You can follow it right here.`,
    dropped:
      "Okay, nothing was ordered. It is still in your cart, in case you change your mind. Would you like something else?",
    cartChanged:
      "Something in the order changed after I showed it to you, so please check it again.",
    expired: "That took a while, so I checked the order again.",
    busy: "Sorry, I can't think straight right now because my AI model is busy. Your cart is safe. Please try again in a minute.",
  },
  Hinglish: {
    because: ({ because, dish }) => {
      const rupees = dish.price - because.price;
      const spice = dish.spiceLevel - because.spiceLevel;
      return [
        `Aapne ${because.name} order kiya tha, yeh usse milta-julta hai`,
        rupees === 0 ? "daam same" : `₹${Math.abs(rupees)} ${rupees < 0 ? "sasta" : "mehenga"}`,
        spice === 0 ? "teekhapan same" : spice < 0 ? "kam teekha" : "zyada teekha",
      ].join(", ");
    },
    ask: (order, total) => `${order}, ₹${total}. Abhi kuch order nahi hua hai. Order kar doon?`,
    askAgain: (total) =>
      `Total ₹${total} hai, jo limit se zyada hai. Pakka order karna hai? Ek baar aur haan boliye.`,
    placed: (restaurant, total, minutes) =>
      `Order ho gaya! ${restaurant} ko mil gaya hai. ₹${total}, lagbhag ${minutes} minute. Aap yahin track kar sakte hain.`,
    dropped:
      "Theek hai, kuch order nahi hua. Cart mein abhi bhi hai, agar mann badle. Kuch aur dekhein?",
    cartChanged: "Dikhane ke baad order mein kuch badal gaya, toh ek baar phir dekh lijiye.",
    expired: "Thoda time ho gaya tha, isliye maine order phir se check kiya.",
    busy: "Sorry, abhi mera AI model busy hai. Aapka cart safe hai. Ek minute mein phir se try kijiye.",
  },
};
