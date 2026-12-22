import { cancelOrder } from "@/commerce/orders";
import { userRoute } from "@/lib/api";

export const POST = userRoute<{ id: string }>((userId, _request, { id }) =>
  cancelOrder(userId, id),
);
