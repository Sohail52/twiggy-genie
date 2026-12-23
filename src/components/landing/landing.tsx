import Link from "next/link";
import { areasByCity } from "@/commerce/locations";
import { CUISINES } from "@/commerce/types";
import { DeliveryScene } from "./delivery-scene";
import { OrderDemo } from "./order-demo";
import "./landing.css";

const RULES = [
  { title: "Your allergies", text: "A dish that contains something you avoid cannot be added." },
  { title: "Your diet", text: "Veg, Jain, eggetarian or non-veg. It is checked on every dish." },
  { title: "Your money", text: "Above ₹2,000, or above your own budget, you are asked twice." },
  { title: "Your yes", text: "You see the dishes, total and address before anything is ordered." },
];

function Cuisines() {
  return CUISINES.map((cuisine) => (
    <span key={cuisine} className="flex items-center gap-8 pr-8">
      {cuisine}
      <span className="size-2.5 rounded-full bg-saffron" />
    </span>
  ));
}

/** What a visitor sees before logging in. */
export function Landing() {
  const cities = Object.keys(areasByCity());
  return (
    <div className="landing">
      <section className="hero">
        <div className="relative z-1 mx-auto max-w-6xl px-4 pt-8 xl:pt-10">
          <div>
            <h1 className="text-4xl leading-none font-extrabold text-plum sm:text-5xl 2xl:text-6xl">
              Say what you want to eat. <br className="max-sm:hidden" />
              Genie orders it.
            </h1>
            <p className="mt-4 max-w-xl text-lg text-plum">
              Tell it your craving, budget and time. It finds the dish, checks your allergies and
              waits for your yes.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/signup" className="button px-6 text-lg">
                Start ordering
              </Link>
              <Link href="/login" className="button-quiet px-6 text-lg">
                Log in
              </Link>
            </div>
          </div>
        </div>
        <DeliveryScene />
        <label className="pause absolute right-4 bottom-3 z-1 flex cursor-pointer items-center gap-2 rounded-full bg-plum px-3 py-1.5 text-sm text-white max-sm:static max-sm:justify-center max-sm:rounded-none max-sm:pb-3">
          <input id="pause-motion" type="checkbox" className="accent-saffron" />
          Pause motion
        </label>
      </section>

      <div className="overflow-hidden bg-brand py-4 font-display text-2xl font-bold text-white">
        <p className="sr-only">Cuisines: {CUISINES.join(", ")}</p>
        <div aria-hidden className="ticker">
          {/* Twice for the loop, and twice again so that wide screens are filled. */}
          <Cuisines />
          <Cuisines />
          <Cuisines />
          <Cuisines />
        </div>
      </div>

      <section className="mx-auto max-w-6xl px-4 py-14 md:py-20">
        <h2 className="text-4xl leading-tight font-bold">One message in, one dinner on its way</h2>
        <p className="mt-2 mb-8 max-w-xl text-lg text-muted">
          You see every step Genie takes, and the cart fills up next to the chat. Type or speak, in
          English or Hinglish.
        </p>
        <OrderDemo />
      </section>

      <section className="bg-plum text-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 md:grid-cols-[1fr_1.4fr] md:py-20">
          <h2 className="text-4xl leading-tight font-bold">
            Four things Genie can never talk its way around
          </h2>
          <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {RULES.map(({ title, text }) => (
              <div key={title}>
                <dt className="font-display text-2xl font-bold text-saffron">{title}</dt>
                <dd className="mt-1">{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-10 px-4 py-14 md:grid-cols-2 md:py-20">
        <div>
          <h2 className="text-4xl leading-tight font-bold">120 restaurants in six cities</h2>
          <p className="mt-2 text-lg text-muted">
            3,000 dishes, each with its price, spice level and allergens.
          </p>
          <ul className="mt-5 flex flex-wrap gap-2">
            {cities.map((city) => (
              <li key={city} className="chip px-4 py-2 text-base">
                {city}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="text-4xl leading-tight font-bold">Already use another assistant?</h2>
          <p className="mt-2 text-lg text-muted">
            Connect Claude, Cursor or any other MCP client to your Twiggy account. The same rules
            apply there, because they live on our side.
          </p>
          <Link href="/signup" className="button mt-5 px-6 text-lg">
            Create your account
          </Link>
        </div>
      </section>

      <footer className="border-t border-line bg-card">
        <p className="mx-auto max-w-6xl px-4 py-6 text-sm text-muted">
          Twiggy is a demo. Restaurants, orders and deliveries are simulated.
        </p>
      </footer>
    </div>
  );
}
