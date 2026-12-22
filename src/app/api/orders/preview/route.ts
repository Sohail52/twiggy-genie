import { previewOrder } from "@/commerce/orders";
import { userRoute } from "@/lib/api";

export const POST = userRoute((userId) => previewOrder(userId));
