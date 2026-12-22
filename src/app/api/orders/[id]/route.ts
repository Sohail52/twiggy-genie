import { trackOrder } from "@/commerce/orders";
import { userRoute } from "@/lib/api";

export const GET = userRoute<{ id: string }>((userId, _request, { id }) => trackOrder(userId, id));
