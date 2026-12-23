import { z } from "zod";
import { getConversation } from "@/genie/store";
import { userRoute } from "@/lib/api";

export const GET = userRoute<{ id: string }>((userId, _request, { id }) =>
  getConversation(userId, z.uuid().parse(id)),
);
