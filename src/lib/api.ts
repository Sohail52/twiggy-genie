import { z, ZodError } from "zod";
import { CommerceError } from "@/commerce/errors";
import { userIdForBearer } from "@/commerce/tokens";
import { currentUserId } from "./session";

function errorResponse(error: unknown): Response {
  if (error instanceof CommerceError) {
    const { code, message, details, status } = error;
    return Response.json({ error: { code, message, details } }, { status });
  }
  if (error instanceof ZodError) {
    const [issue] = error.issues;
    const field = issue.path.join(".");
    const message = field ? `${field}: ${issue.message}` : issue.message;
    return Response.json({ error: { code: "INVALID_INPUT", message } }, { status: 400 });
  }
  console.error(error);
  const message = "Something went wrong. Please try again.";
  return Response.json({ error: { code: "INTERNAL", message } }, { status: 500 });
}

/**
 * Browsers attach our cookie even when another site sends the request, so a
 * change is only accepted if it comes from our own pages. Tools such as curl
 * send no Origin header and hold no victim's cookie, so they are let through.
 */
function assertSameOrigin(request: Request): void {
  if (request.method === "GET") return;
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    throw new CommerceError("INVALID_INPUT", "Requests from other sites are not accepted.");
  }
}

type Context<P> = { params: Promise<P> };

/** Wraps a route that anyone may call. */
export function publicRoute<P = object>(run: (request: Request, params: P) => Promise<unknown>) {
  return async (request: Request, context: Context<P>): Promise<Response> => {
    try {
      assertSameOrigin(request);
      const result = await run(request, await context.params);
      return result instanceof Response ? result : Response.json(result ?? { ok: true });
    } catch (error) {
      return errorResponse(error);
    }
  };
}

type UserRun<P> = (userId: string, request: Request, params: P) => Promise<unknown>;

function routeFor<P>(findUser: (request: Request) => Promise<string | null>, run: UserRun<P>) {
  return publicRoute<P>(async (request, params) => {
    const userId = await findUser(request);
    if (!userId) throw new CommerceError("UNAUTHENTICATED", "Please log in.");
    return run(userId, request, params);
  });
}

/** Wraps a route that needs a login. The user id only ever comes from here. */
export const userRoute = <P = object>(run: UserRun<P>) => routeFor(currentUserId, run);

/** Also accepts a bearer token, so that scripts such as the evals can chat with Genie. */
export const userOrTokenRoute = <P = object>(run: UserRun<P>) =>
  routeFor(
    (request) =>
      request.headers.has("authorization") ? userIdForBearer(request) : currentUserId(),
    run,
  );

export async function readJson<T extends z.ZodType>(
  request: Request,
  schema: T,
): Promise<z.output<T>> {
  const body = await request.json().catch(() => {
    throw new CommerceError("INVALID_INPUT", "The request body must be JSON.");
  });
  return schema.parse(body);
}

export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
}
