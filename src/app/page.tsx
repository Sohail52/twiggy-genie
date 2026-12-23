import { randomUUID } from "node:crypto";
import { viewCart } from "@/commerce/cart";
import { usualOrders } from "@/commerce/orders";
import { difference, similarToPastOrders } from "@/commerce/similar";
import { CartPanel } from "@/components/cart-panel";
import { Chat } from "@/components/chat";
import { latestConversation } from "@/genie/store";
import { rupees } from "@/lib/format";
import { requireUser } from "@/lib/session";

/** Ideas that suit the time of day in India. */
function suggestions(): string[] {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit" }).format(),
  );
  const always = ["Something spicy under ₹400", "Kuch halka khana hai, jaldi"];
  if (hour >= 5 && hour < 11) return ["A quick South Indian breakfast", ...always];
  if (hour >= 11 && hour < 16) return ["Lunch in under 30 minutes", ...always];
  if (hour >= 16 && hour < 19) return ["An evening snack", ...always];
  if (hour >= 19 && hour < 23) return ["Dinner in under 30 minutes", ...always];
  return ["A late-night dessert", ...always];
}

export default async function GeniePage() {
  const userId = await requireUser();
  const [conversation, cart, usual, similar] = await Promise.all([
    latestConversation(userId),
    viewCart(userId),
    usualOrders(userId),
    similarToPastOrders(userId),
  ]);
  const ideas = suggestions();
  const dishes = cart.items.reduce((sum, item) => sum + item.quantity, 0);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="min-w-0">
        {dishes > 0 && (
          <a href="#cart" className="mb-2 block underline lg:hidden">
            Cart: {dishes} {dishes === 1 ? "dish" : "dishes"}, {rupees(cart.total)}
          </a>
        )}
        <Chat
          conversationId={conversation?.id ?? randomUUID()}
          initialMessages={conversation?.messages ?? []}
          similar={similar.map((match) => ({
            because: match.because.name,
            name: match.dish.name,
            restaurant: match.restaurant.name,
            price: match.dish.price,
            minutes: match.dish.etaMinutes,
            difference: difference(match),
          }))}
          suggestions={usual.length > 0 ? ["My usual", ...ideas] : ideas}
        />
      </div>
      <div id="cart">
        <CartPanel cart={cart} />
      </div>
    </div>
  );
}
