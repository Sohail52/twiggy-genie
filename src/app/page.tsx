import { randomUUID } from "node:crypto";
import { getProfile } from "@/commerce/accounts";
import { viewCart } from "@/commerce/cart";
import { usualOrders } from "@/commerce/orders";
import { plainName, similarToPastOrders } from "@/commerce/similar";
import { CartPanel } from "@/components/cart-panel";
import { Chat } from "@/components/chat";
import { Icon } from "@/components/icons";
import { Landing } from "@/components/landing/landing";
import { ProfileSummary } from "@/components/profile-summary";
import { currentConversation, listConversations } from "@/genie/store";
import { rupees } from "@/lib/format";
import { currentSession } from "@/lib/session";

const hourInIndia = () =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit" }).format());

function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  return "Good evening";
}

/** Ideas that suit the time of day. */
function suggestions(hour: number): string[] {
  const always = ["Something spicy under ₹400", "Kuch halka khana hai, jaldi"];
  if (hour >= 5 && hour < 11) return ["A quick South Indian breakfast", ...always];
  if (hour >= 11 && hour < 16) return ["Lunch in under 30 minutes", ...always];
  if (hour >= 16 && hour < 19) return ["An evening snack", ...always];
  if (hour >= 19 && hour < 23) return ["Dinner in under 30 minutes", ...always];
  return ["A late-night dessert", ...always];
}

/** The homepage for visitors, and Genie for users who are logged in. */
export default async function HomePage() {
  const session = await currentSession();
  return session ? <Genie {...session} /> : <Landing />;
}

async function Genie({ userId, loggedInAt }: { userId: string; loggedInAt: Date }) {
  const [profile, conversation, history, cart, usual, similar] = await Promise.all([
    getProfile(userId),
    currentConversation(userId, loggedInAt),
    listConversations(userId),
    viewCart(userId),
    usualOrders(userId),
    similarToPastOrders(userId),
  ]);
  const hour = hourInIndia();
  const ideas = suggestions(hour);
  const dishes = cart.items.reduce((sum, item) => sum + item.quantity, 0);
  // An empty cart has nothing to say, so the chat gets its room.
  const showCart = dishes > 0 || cart.extraAllergens.length > 0 || cart.maxTotal !== null;
  return (
    <div className={`grid gap-8 ${showCart ? "lg:grid-cols-[1fr_20rem]" : ""}`}>
      {/* As tall as the screen, less the header and, on a phone, the menu at the bottom. */}
      <div className="flex h-[calc(100dvh-7rem)] min-h-112 min-w-0 flex-col gap-3 max-md:h-[calc(100dvh-11rem)]">
        {dishes > 0 && (
          <a
            href="#cart"
            className="flex items-center gap-2 rounded-xl bg-plum px-4 py-3 font-medium text-white lg:hidden"
          >
            <Icon name="cart" />
            {dishes} {dishes === 1 ? "dish" : "dishes"} in your cart
            <span className="ml-auto tabular-nums">{rupees(cart.total)}</span>
          </a>
        )}
        <Chat
          conversationId={conversation?.id ?? randomUUID()}
          initialMessages={conversation?.messages ?? []}
          history={history}
          greeting={`${greeting(hour)}, ${profile.name.trim().split(/\s+/)[0]}`}
          rules={<ProfileSummary profile={profile} />}
          similar={similar.map((match) => ({
            because: plainName(match.because.name),
            name: match.dish.name,
            shortName: plainName(match.dish.name),
            restaurant: match.restaurant.name,
            price: match.dish.price,
            minutes: match.dish.etaMinutes,
          }))}
          suggestions={usual.length > 0 ? ["My usual", ...ideas] : ideas}
        />
      </div>
      {showCart && (
        <div id="cart">
          <CartPanel cart={cart} />
        </div>
      )}
    </div>
  );
}
