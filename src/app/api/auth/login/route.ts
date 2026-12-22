import { logIn, loginInput } from "@/commerce/accounts";
import { rateLimit } from "@/commerce/rate-limit";
import { clientIp, publicRoute, readJson } from "@/lib/api";
import { startSession } from "@/lib/session";

export const POST = publicRoute(async (request) => {
  const input = await readJson(request, loginInput);
  // Per address and per account, so neither many IPs nor many emails get far.
  await rateLimit(`login-ip:${clientIp(request)}`, 50, 15 * 60);
  await rateLimit(`login-email:${input.email}`, 10, 15 * 60);
  await startSession(await logIn(input));
});
