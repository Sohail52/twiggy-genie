import { notFound } from "next/navigation";
import { viewCart } from "@/commerce/cart";
import { CommerceError } from "@/commerce/errors";
import { getMenu } from "@/commerce/search";
import { CartPanel } from "@/components/cart-panel";
import { DishRow } from "@/components/dish-row";
import { requireUser } from "@/lib/session";

export default async function RestaurantPage({ params }: PageProps<"/restaurants/[id]">) {
  const userId = await requireUser();
  const { id } = await params;
  const [menu, cart] = await Promise.all([
    getMenu(userId, id).catch((error) => {
      if (error instanceof CommerceError && error.code === "NOT_FOUND") notFound();
      throw error;
    }),
    viewCart(userId),
  ]);
  const { restaurant } = menu;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="min-w-0">
        <h1 className="text-3xl font-bold">{restaurant.name}</h1>
        <p className="text-muted">
          {restaurant.cuisine} · {restaurant.city} · {restaurant.rating}★ · {restaurant.openHours}
        </p>
        {!restaurant.isOpen && <p className="mt-2 text-bad">Closed. Not taking orders.</p>}
        {!menu.deliversToYou && (
          <p className="mt-2 text-bad">This restaurant does not deliver to your city.</p>
        )}
        <ul className="card mt-4">
          {menu.dishes.map((dish) => (
            <DishRow key={dish.id} dish={dish} canOrder={restaurant.isOpen && menu.deliversToYou} />
          ))}
        </ul>
      </div>
      <CartPanel cart={cart} />
    </div>
  );
}
