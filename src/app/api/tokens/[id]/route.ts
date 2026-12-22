import { revokeApiToken } from "@/commerce/tokens";
import { userRoute } from "@/lib/api";

export const DELETE = userRoute<{ id: string }>((userId, _request, { id }) =>
  revokeApiToken(userId, id),
);
