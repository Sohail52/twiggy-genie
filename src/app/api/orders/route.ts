import { listOrders, placeOrder, placeOrderInput } from "@/commerce/orders";
import { readJson, userRoute } from "@/lib/api";

export const GET = userRoute(async (userId) => ({ orders: await listOrders(userId) }));

export const POST = userRoute(async (userId, request) => {
  const { confirmationId } = await readJson(request, placeOrderInput);
  return placeOrder(userId, confirmationId);
});
