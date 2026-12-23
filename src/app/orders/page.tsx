import Link from "next/link";
import { listOrders } from "@/commerce/orders";
import type { OrderStatus } from "@/commerce/types";
import { Icon } from "@/components/icons";
import { rupees, STATUS_LABEL } from "@/lib/format";
import { requireUser } from "@/lib/session";

function statusColor(status: OrderStatus): string {
  if (status === "DELIVERED") return "bg-good/10 text-good";
  if (status === "CANCELLED") return "bg-line text-muted";
  return "bg-brand-soft text-brand-dark";
}

export default async function OrdersPage() {
  const orders = await listOrders(await requireUser());
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-4 text-3xl font-bold">Your orders</h1>
      {orders.length === 0 && (
        <div className="card py-10 text-center">
          <Icon name="orders" className="mx-auto size-10 text-brand" />
          <p className="mt-2 mb-4">You have not ordered anything yet.</p>
          <Link href="/" className="button">
            Ask Genie
          </Link>
        </div>
      )}
      <ul className="space-y-3">
        {orders.map((order) => (
          <li key={order.id}>
            <Link href={`/orders/${order.id}`} className="card block hover:border-brand">
              <span className="flex justify-between gap-3">
                <span className="font-display text-lg leading-tight font-bold">
                  {order.restaurant.name}
                </span>
                <span
                  className={`h-fit shrink-0 rounded-full px-3 py-0.5 text-sm ${statusColor(order.status)}`}
                >
                  {STATUS_LABEL[order.status]}
                </span>
              </span>
              <span className="text-sm text-muted">
                {order.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")} ·{" "}
                {rupees(order.total)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
