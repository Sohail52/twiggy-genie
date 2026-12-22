import { signUp, signupInput } from "@/commerce/accounts";
import { rateLimit } from "@/commerce/rate-limit";
import { clientIp, publicRoute, readJson } from "@/lib/api";
import { startSession } from "@/lib/session";

export const POST = publicRoute(async (request) => {
  await rateLimit(`signup:${clientIp(request)}`, 20, 60 * 60);
  await startSession(await signUp(await readJson(request, signupInput)));
});
