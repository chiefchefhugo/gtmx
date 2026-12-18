"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

type Device = { id: string; label: string; createdAt: string; lastUsedAt: string | null; expiresAt: string };
const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric" });

/** Settings → Outlook add-in: one-time pairing code and the list of paired devices with revoke. */
export function AddinSection({ initial }: { initial: Device[] }) {
  const [devices, setDevices] = useState(initial);
  const [pairing, setPairing] = useState<{ code: string; expiresAt: string } | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function generate() {
    setBusy(true);
    setMsg("");
    const res = await fetch("/api/settings/addin/pairing", { method: "POST" });
    setBusy(false);
    if (res.ok) setPairing(await res.json());
    else setMsg("Could not create a code. Sign in again and retry.");
  }

  async function revoke(id: string) {
    const res = await fetch(`/api/settings/addin/devices/${id}`, { method: "DELETE" });
    if (res.ok) {
      setDevices((d) => d.filter((x) => x.id !== id));
      setMsg("Device revoked. The pane there asks for a new code.");
    } else setMsg("Could not revoke that device.");
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <span className="micro">Pair a device</span>
        <p className="text-ink-2">Open the GTMx pane in Outlook, then enter a code here once. A code works one time and expires after 10 minutes.</p>
        <div className="flex flex-wrap items-center gap-4">
          <Button type="button" onClick={generate} disabled={busy}>
            {busy ? "Creating…" : "Generate pairing code"}
          </Button>
          {pairing && (
            <p className="font-display text-[1.5rem] font-semibold tracking-[0.08em] tabular" aria-live="polite" data-testid="pairing-code">
              {pairing.code}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-col">
        <span className="micro pb-1">Paired devices</span>
        {devices.length === 0 ? (
          <p className="py-2 text-ink-2">None yet.</p>
        ) : (
          <ul>
            {devices.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-3">
                <div className="min-w-0">
                  <p className="font-semibold">{d.label}</p>
                  <p className="text-small text-ink-3 tabular">
                    Paired {when.format(new Date(d.createdAt))} · {d.lastUsedAt ? `used ${when.format(new Date(d.lastUsedAt))}` : "not used yet"}
                  </p>
                </div>
                <Button type="button" variant="quiet" onClick={() => revoke(d.id)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p role="status" aria-live="polite" className="min-h-5 pt-2 text-small font-medium text-ink-2">
          {msg}
        </p>
      </div>
      <p className="text-small text-ink-3">The pane is read-only: it can look up an account by email address and nothing else. It cannot send, log or change anything.</p>
    </div>
  );
}
