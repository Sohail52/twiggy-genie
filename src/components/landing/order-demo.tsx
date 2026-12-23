import { DietMark, Lamp } from "@/components/icons";

/**
 * A sample order that plays by itself. Each piece has a class from step-1 to
 * step-7, and landing.css shows them one after another. The dish is a real one
 * from our menus, so the numbers match what Genie would find.
 */
export function OrderDemo() {
  return (
    <figure className="demo">
      <div className="grid overflow-hidden rounded-3xl border border-line bg-card shadow-xl md:grid-cols-[1fr_17rem]">
        <div className="space-y-3 p-5 sm:p-6">
          <p className="flex items-center gap-2 font-display text-lg font-bold">
            <Lamp className="size-8" /> Genie
          </p>
          <p className="step step-1 ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-brand px-4 py-2 text-white">
            Something spicy under ₹300, in 30 minutes. No peanuts, I&apos;m vegetarian.
          </p>
          <p className="step step-2 text-sm text-muted">
            <span className="text-good">✓</span> Searched veg only, spice 3+, up to ₹300, within 30
            min, without peanut
          </p>
          <p className="step step-3 text-sm text-muted">
            <span className="text-good">✓</span> Cart: 1 × Mysore Masala Dosa · ₹272
          </p>
          <p className="step step-4 max-w-md">
            Mysore Masala Dosa from Sweet Corner 85: spice 4 of 5, no listed allergens, 17 minutes.
            Shall I order it for ₹272?
          </p>
          <p className="step step-5 ml-auto w-fit rounded-2xl rounded-br-md bg-brand px-4 py-2 text-white">
            Yes
          </p>
          <p className="step step-6 text-sm text-muted">
            <span className="text-good">✓</span> Placed the order
          </p>
        </div>
        <div className="border-t border-line bg-brand-soft p-5 sm:p-6 md:border-t-0 md:border-l">
          <p className="font-display text-lg font-bold">Your cart</p>
          <div className="step step-3 mt-3">
            <p className="flex justify-between gap-3">
              <span className="flex gap-2">
                <span className="mt-1">
                  <DietMark type="veg" />
                </span>
                Mysore Masala Dosa
              </span>
              <span>₹272</span>
            </p>
            <p className="mt-3 flex justify-between border-t border-brand/20 pt-3 font-bold">
              <span>Total</span>
              <span>₹272</span>
            </p>
          </div>
          <div className="step step-7 mt-6">
            <p className="font-medium">Out for delivery</p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-card">
              <div className="progress h-full rounded-full bg-good" />
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-3 text-sm text-muted">
        A sample order, for someone in the centre of Bengaluru.
      </figcaption>
    </figure>
  );
}
