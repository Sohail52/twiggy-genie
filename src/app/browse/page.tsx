import Link from "next/link";
import { viewCart } from "@/commerce/cart";
import { searchInput, searchRestaurants, type SearchResult } from "@/commerce/search";
import { CUISINES } from "@/commerce/types";
import { CartPanel } from "@/components/cart-panel";
import { DishRow } from "@/components/dish-row";
import { parseSearchParams } from "@/lib/search-params";
import { requireUser } from "@/lib/session";

function hiddenNote({ byAllergen, byDiet }: SearchResult["hidden"]) {
  const parts = [
    byAllergen > 0 && `${byAllergen} contain something you avoid`,
    byDiet > 0 && `${byDiet} do not fit your diet`,
  ].filter(Boolean);
  return parts.length > 0 ? `Hidden dishes: ${parts.join(", ")}.` : null;
}

export default async function BrowsePage({ searchParams }: PageProps<"/browse">) {
  const userId = await requireUser();
  const params = await searchParams;
  // A hand-edited address should show the plain list, not an error page.
  const text = (key: string) => (typeof params[key] === "string" ? params[key] : "");
  const parsed = searchInput.safeParse({
    ...parseSearchParams({
      query: text("query"),
      cuisine: text("cuisine"),
      maxPrice: text("maxPrice"),
      minRating: text("minRating"),
      maxEtaMinutes: text("maxEtaMinutes"),
      minSpice: text("minSpice"),
      vegOnly: text("vegOnly") === "true" ? "true" : "",
    }),
    limit: 20,
    dishesPerRestaurant: 3,
  });
  const [result, cart] = await Promise.all([
    searchRestaurants(userId, parsed.success ? parsed.data : { limit: 20 }),
    viewCart(userId),
  ]);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="min-w-0">
        <h1 className="mb-4 text-3xl font-bold">Food in {result.city}</h1>
        <form className="card grid grid-cols-2 items-end gap-3 sm:grid-cols-3">
          <label className="col-span-2 sm:col-span-1">
            Dish or restaurant
            <input name="query" defaultValue={text("query")} maxLength={100} className="field" />
          </label>
          <label>
            Cuisine
            <select name="cuisine" defaultValue={text("cuisine")} className="field">
              <option value="">Any</option>
              {CUISINES.map((cuisine) => (
                <option key={cuisine}>{cuisine}</option>
              ))}
            </select>
          </label>
          <label>
            Spice
            <select name="minSpice" defaultValue={text("minSpice")} className="field">
              <option value="">Any</option>
              <option value="3">Spicy</option>
              <option value="4">Very spicy</option>
            </select>
          </label>
          <label>
            Max price (₹)
            <input
              name="maxPrice"
              type="number"
              min={1}
              defaultValue={text("maxPrice")}
              className="field"
            />
          </label>
          <label>
            Max minutes
            <input
              name="maxEtaMinutes"
              type="number"
              min={1}
              defaultValue={text("maxEtaMinutes")}
              className="field"
            />
          </label>
          <label>
            Min rating
            <select name="minRating" defaultValue={text("minRating")} className="field">
              <option value="">Any</option>
              <option value="3.5">3.5</option>
              <option value="4">4</option>
              <option value="4.5">4.5</option>
            </select>
          </label>
          <label className="flex min-h-10 items-center gap-2">
            <input
              type="checkbox"
              name="vegOnly"
              value="true"
              defaultChecked={text("vegOnly") === "true"}
            />
            Veg only
          </label>
          <button className="button">Search</button>
          <Link href="/browse" className="button-quiet">
            Reset
          </Link>
        </form>
        <p className="my-3 text-muted">
          {result.totalRestaurants} open restaurants match. {hiddenNote(result.hidden)}
        </p>
        <ul className="space-y-4">
          {result.restaurants.map((restaurant) => (
            <li key={restaurant.id} className="card">
              <h2 className="text-xl leading-tight font-bold">
                <Link href={`/restaurants/${restaurant.id}`} className="hover:underline">
                  {restaurant.name}
                </Link>
              </h2>
              <p className="mb-2 text-sm text-muted">
                {restaurant.cuisine} · {restaurant.rating}★ · {restaurant.matchingDishes} matching
                dishes
              </p>
              <ul>
                {restaurant.dishes.map((dish) => (
                  <DishRow key={dish.id} dish={dish} canOrder />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </div>
      <CartPanel cart={cart} />
    </div>
  );
}
