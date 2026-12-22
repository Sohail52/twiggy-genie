import { createEvalUser, evalProfileInput } from "@/commerce/accounts";
import { rateLimit } from "@/commerce/rate-limit";
import { createApiToken, EVAL_TOKEN_HOURS } from "@/commerce/tokens";
import { clientIp, publicRoute, readJson } from "@/lib/api";

/** Required by the brief: a fresh user with this profile, and their token. */
export const POST = publicRoute(async (request) => {
  await rateLimit(`eval-token:${clientIp(request)}`, 500, 60 * 60);
  const userId = await createEvalUser(await readJson(request, evalProfileInput));
  const { token } = await createApiToken(userId, "Eval", EVAL_TOKEN_HOURS);
  return { token };
});
