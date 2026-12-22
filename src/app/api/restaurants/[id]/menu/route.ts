import { getMenu } from "@/commerce/search";
import { userRoute } from "@/lib/api";

export const GET = userRoute<{ id: string }>((userId, _request, { id }) => getMenu(userId, id));
