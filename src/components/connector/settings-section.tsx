"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

type Client = { id: string; name: string; redirectHost: string; scopes: string[]; createdAt: string; lastUsedAt: string | null };
const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const SCOPE_SHORT: Record<string, string> = { "gtmx:read": "read", "gtmx:drafts": "save drafts", "gtmx:log": "log touches" };

export const CONNECTOR_GUIDE_URL = "https://github.com/chiefchefhugo/gtmx/blob/main/docs/CONNECTOR.md";

/** mcp stream: Settings → Claude connector. The URL to paste into Claude, connected clients with revoke, and an off switch. */
export function ConnectorSection({ url, initialEnabled, initialClients }: { url: string; initialEnabled: boolean; initialClients: Client[] }) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [clients, setClients] = useState(initialClients);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setMsg("Connector address copied.");
    } catch {
      setMsg("Select the address and copy it.");
    }
  }

  async function toggle() {
    setBusy(true);
    const next = !enabled;
    const res = await fetch("/api/settings/connector", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: next }) });
    setBusy(false);
    if (res.ok) {
      setEnabled(next);
      setMsg(next ? "Connector on. Claude can reach GTMx again." : "Connector off. Claude gets an error until you turn it back on.");
    } else setMsg("Could not change the setting. Sign in again and retry.");
  }

  async function revoke(id: string) {
    const res = await fetch(`/api/settings/connector/clients/${id}`, { method: "DELETE" });
    if (res.ok) {
      setClients((c) => c.filter((x) => x.id !== id));
      setMsg("Disconnected. That Claude has to connect again to use GTMx.");
    } else setMsg("Could not disconnect it.");
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <span className="micro">Connector address</span>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <code className="min-h-11 min-w-0 flex-1 border border-line bg-paper px-3 py-2.5 text-[0.9375rem] break-all select-all" data-testid="connector-url">
            {url}
          </code>
          <Button type="button" onClick={copy}>
            Copy
          </Button>
        </div>
        <p className="text-ink-2">
          In Claude: <strong className="font-semibold text-ink">Customize → Connectors → Add custom connector</strong>, name it GTMx, paste this address, then
          sign in here and approve. Then ask, for example, “Use GTMx to write a follow-up to Juha at Vesi.”{" "}
          <a href={CONNECTOR_GUIDE_URL} className="font-semibold text-ink underline underline-offset-4" target="_blank" rel="noreferrer">
            Step-by-step guide
          </a>
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-rule pt-4">
        <div className="min-w-0">
          <p className="font-semibold" id="connector-switch-label">
            Allow Claude to connect
          </p>
          <p className="text-small text-ink-3">Off blocks every connected Claude at once, without disconnecting them.</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-labelledby="connector-switch-label"
          onClick={toggle}
          disabled={busy}
          className="inline-flex h-11 min-w-24 items-center justify-center gap-2 border border-ink px-4 font-semibold transition-colors duration-(--duration-quick) aria-checked:bg-ink aria-checked:text-paper disabled:opacity-40"
        >
          {enabled ? "On" : "Off"}
        </button>
      </div>

      <div className="flex flex-col">
        <span className="micro pb-1">Connected clients</span>
        {clients.length === 0 ? (
          <p className="py-2 text-ink-2">None yet.</p>
        ) : (
          <ul>
            {clients.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-3">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {c.name} <span className="font-normal text-ink-3">· {c.redirectHost}</span>
                  </p>
                  <p className="text-small text-ink-3 tabular">
                    {c.scopes.map((s) => SCOPE_SHORT[s] ?? s).join(", ")} · connected {when.format(new Date(c.createdAt))} · {c.lastUsedAt ? `last used ${when.format(new Date(c.lastUsedAt))}` : "not used yet"}
                  </p>
                </div>
                <Button type="button" variant="quiet" onClick={() => revoke(c.id)} aria-label={`Disconnect ${c.name}`}>
                  Disconnect
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p role="status" aria-live="polite" className="min-h-5 pt-2 text-small font-medium text-ink-2">
          {msg}
        </p>
      </div>
      <p className="text-small text-ink-3">
        Each person connects their own Claude subscription; GTMx never uses anyone else’s AI. Claude sees only what a tool returns to it, and no tool can send email or
        LinkedIn messages: Claude saves drafts here and you send them.
      </p>
    </div>
  );
}
