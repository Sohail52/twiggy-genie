import { createApiToken, listApiTokens, tokenInput, USER_TOKEN_HOURS } from "@/commerce/tokens";
import { readJson, userRoute } from "@/lib/api";

export const GET = userRoute(async (userId) => ({ tokens: await listApiTokens(userId) }));

export const POST = userRoute(async (userId, request) => {
  const { name } = await readJson(request, tokenInput);
  return createApiToken(userId, name, USER_TOKEN_HOURS);
});
