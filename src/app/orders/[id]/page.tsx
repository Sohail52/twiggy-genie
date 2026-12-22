import { notFound } from "next/navigation";
import { CommerceError } from "@/commerce/errors";
import { trackOrder } from "@/commerce/orders";
import { OrderTracker } from "@/components/order-tracker";
import { requireUser } from "@/lib/session";

export default async function OrderPage({ params }: PageProps<"/orders/[id]">) {
  const userId = await requireUser();
  const { id } = await params;
  const order = await trackOrder(userId, id).catch((error) => {
    if (error instanceof CommerceError && error.code === "NOT_FOUND") notFound();
    throw error;
  });
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-4 text-2xl font-bold">{order.restaurant.name}</h1>
      <OrderTracker orderId={order.id} initial={order} />
    </div>
  );
}
