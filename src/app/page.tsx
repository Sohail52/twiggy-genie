import { randomUUID } from "node:crypto";
import { viewCart } from "@/commerce/cart";
import { usualOrders } from "@/commerce/orders";
import { CartPanel } from "@/components/cart-panel";
import { Chat } from "@/components/chat";
import { latestConversation } from "@/genie/store";
import { rupees } from "@/lib/format";
import { requireUser } from "@/lib/session";

const SUGGESTIONS = [
  "Something spicy under ₹400",
  "Dinner in under 30 minutes",
  "Kuch halka khana hai, jaldi",
];

export default async function GeniePage() {
  const userId = await requireUser();
  const [conversation, cart, usual] = await Promise.all([
    latestConversation(userId),
    viewCart(userId),
    usualOrders(userId),
  ]);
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
          suggestions={usual.length > 0 ? ["My usual", ...SUGGESTIONS] : SUGGESTIONS}
        />
      </div>
      <div id="cart">
        <CartPanel cart={cart} />
      </div>
    </div>
  );
}
