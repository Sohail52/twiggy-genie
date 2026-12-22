import Link from "next/link";
import { listOrders } from "@/commerce/orders";
import { rupees, STATUS_LABEL } from "@/lib/format";
import { requireUser } from "@/lib/session";

export default async function OrdersPage() {
  const orders = await listOrders(await requireUser());
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-4 text-2xl font-bold">Your orders</h1>
      {orders.length === 0 && <p className="text-muted">You have not ordered anything yet.</p>}
      <ul className="space-y-3">
        {orders.map((order) => (
          <li key={order.id}>
            <Link href={`/orders/${order.id}`} className="card block hover:border-muted">
              <span className="flex justify-between gap-3">
                <span className="font-medium">{order.restaurant.name}</span>
                <span>{STATUS_LABEL[order.status]}</span>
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
