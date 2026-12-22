import { createMcpHandler } from "mcp-handler";
import { userIdForApiToken } from "@/commerce/tokens";
import { INSTRUCTIONS, registerTools } from "@/mcp/tools";

// Browser-based MCP clients call from other origins. That is safe here because
// this endpoint ignores cookies: without a bearer token there is no access.
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers":
    "authorization, content-type, accept, last-event-id, mcp-protocol-version, mcp-session-id, mcp-method, mcp-name",
  "access-control-expose-headers": "mcp-session-id, www-authenticate",
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(CORS)) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
}

async function handle(request: Request): Promise<Response> {
  const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const userId = token ? await userIdForApiToken(token) : null;
  if (!userId) {
    return withCors(
      Response.json(
        {
          error: "unauthorized",
          message: "Send a valid Twiggy token as 'Authorization: Bearer <token>'.",
        },
        { status: 401, headers: { "www-authenticate": 'Bearer realm="twiggy"' } },
      ),
    );
  }
  // A new server for each request, tied to this user. Nothing is kept between
  // requests, so users cannot mix and any serverless instance can answer.
  const mcp = createMcpHandler((server) => registerTools(server, userId), {
    serverInfo: { name: "twiggy", version: "1.0.0" },
    instructions: INSTRUCTIONS,
    maxSubscriptions: 0,
  });
  return withCors(await mcp(request));
}

export { handle as DELETE, handle as GET, handle as POST };

export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
