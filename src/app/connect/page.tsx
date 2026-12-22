import { headers } from "next/headers";
import { listApiTokens } from "@/commerce/tokens";
import { ConnectPanel } from "@/components/connect-panel";
import { requireUser } from "@/lib/session";

export default async function ConnectPage() {
  const tokens = await listApiTokens(await requireUser());
  const head = await headers();
  const host = head.get("host") ?? "localhost:3000";
  const protocol = head.get("x-forwarded-proto") ?? "http";
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-1 text-2xl font-bold">Connect an AI assistant</h1>
      <p className="mb-4 text-muted">
        A token lets an assistant search, fill your cart and order as you. Your diet and allergen
        rules still apply.
      </p>
      <ConnectPanel tokens={tokens} mcpUrl={`${protocol}://${host}/mcp`} />
    </div>
  );
}
