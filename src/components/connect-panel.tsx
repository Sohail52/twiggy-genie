"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ApiTokenInfo } from "@/commerce/tokens";
import { callApi } from "@/lib/client";
import { ErrorText } from "./error-text";
import { useAction } from "./use-action";

const DATE = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

function setups(url: string, token: string) {
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  // Claude Desktop only runs local commands from this file, so mcp-remote
  // passes messages on. On Windows it breaks arguments that contain a space,
  // which is why "Bearer ..." sits in env.
  const args = ["-y", "mcp-remote", url, "--header", "Authorization:${AUTH_HEADER}"];
  return [
    {
      name: "Claude Desktop",
      where: "Settings > Developer > Edit Config. Needs Node. Restart Claude Desktop after saving.",
      code: json({
        mcpServers: {
          twiggy: { command: "npx", args, env: { AUTH_HEADER: `Bearer ${token}` } },
        },
      }),
    },
    {
      name: "Cursor",
      where: ".cursor/mcp.json in your home or project folder.",
      code: json({
        mcpServers: { twiggy: { url, headers: { Authorization: `Bearer ${token}` } } },
      }),
    },
    {
      name: "Claude Code",
      where: "Run in a terminal.",
      code: `claude mcp add --transport http twiggy ${url} --header "Authorization: Bearer ${token}"`,
    },
    {
      name: "MCP Inspector",
      where: "Run in a terminal. Lists the tools.",
      code: `npx @modelcontextprotocol/inspector --cli ${url} --transport http --method tools/list --header "Authorization: Bearer ${token}"`,
    },
  ];
}

export function ConnectPanel({ tokens, mcpUrl }: { tokens: ApiTokenInfo[]; mcpUrl: string }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [created, setCreated] = useState<string | null>(null);

  function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = new FormData(form).get("name");
    void run(async () => {
      const { token } = await callApi<{ token: string }>("POST", "/api/tokens", { name });
      setCreated(token);
      form.reset();
      router.refresh();
    });
  }

  const revoke = (id: string) =>
    run(async () => {
      await callApi("DELETE", `/api/tokens/${id}`);
      router.refresh();
    });

  return (
    <div className="space-y-6">
      <section className="card">
        <h2 className="text-lg font-bold">Tokens</h2>
        <form onSubmit={create} className="mt-2 flex flex-wrap items-end gap-3">
          <label className="grow">
            Name
            <input
              name="name"
              required
              maxLength={60}
              placeholder="Claude on my laptop"
              className="field"
            />
          </label>
          <button disabled={busy} className="button">
            Create token
          </button>
        </form>
        <ErrorText>{error}</ErrorText>
        {created && (
          <div role="status" className="mt-4">
            <p>Copy this token now. It will not be shown again.</p>
            <code className="mt-1 block rounded-xl border border-line bg-paper p-3 break-all">
              {created}
            </code>
          </div>
        )}
        <ul className="mt-4">
          {tokens.map((token) => (
            <li
              key={token.id}
              className="flex items-center justify-between gap-3 border-t border-line py-2"
            >
              <span>
                {token.name}{" "}
                <span className="text-sm text-muted">until {DATE.format(token.expiresAt)}</span>
              </span>
              <button
                disabled={busy}
                onClick={() => revoke(token.id)}
                aria-label={`Revoke ${token.name}`}
                className="button-quiet"
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2 className="text-lg font-bold">Set up your assistant</h2>
        <p className="mt-1 text-muted">
          Server address: <code>{mcpUrl}</code>
          {!created && ". Create a token above to fill it in below."}
        </p>
        {setups(mcpUrl, created ?? "YOUR_TOKEN").map((setup) => (
          <div key={setup.name} className="mt-4">
            <h3 className="font-bold">{setup.name}</h3>
            <p className="text-sm text-muted">{setup.where}</p>
            <pre className="mt-1 overflow-x-auto rounded-xl border border-line bg-paper p-3 text-sm">
              {setup.code}
            </pre>
          </div>
        ))}
      </section>
    </div>
  );
}
