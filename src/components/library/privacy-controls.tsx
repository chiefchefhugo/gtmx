"use client";

import { useId, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

/**
 * GDPR for one person: download their data, or erase them after typing their name.
 * polish stream: the "Privacy" toggle sits at the end of the person's own row (children), so a
 * list of people reads as one row each instead of a row plus a lone label.
 */
export function PrivacyControls({ contactId, fullName, children }: { contactId: string; fullName: string; children?: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const [typed, setTyped] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const match = typed.trim().toLowerCase() === fullName.trim().toLowerCase();

  async function erase() {
    setBusy(true);
    const r = await fetch(`/api/contacts/${contactId}/privacy`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: typed }) });
    const data = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg(data.error ?? "Could not erase.");
    router.refresh();
  }

  return (
    <>
      <div className="flex items-center gap-1 py-2.5">
        <div className="flex min-w-0 flex-1 items-center justify-between gap-3">{children}</div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={`Privacy for ${fullName}`}
          onClick={() => setOpen((v) => !v)}
          className={`micro inline-flex h-11 shrink-0 items-center px-2 transition-colors duration-(--duration-quick) hover:text-ink ${open ? "text-ink" : ""}`}
        >
          Privacy
        </button>
      </div>
      <div id={panelId} hidden={!open} className="flex flex-col gap-3 pb-4">
        <a href={`/api/contacts/${contactId}/privacy`} download className="micro flex min-h-11 items-center self-start underline decoration-rule underline-offset-4 hover:decoration-ink">
          Export this person&apos;s data (JSON)
        </a>
        <label className="flex flex-col gap-1.5">
          <span className="text-small text-ink-2">
            Erase removes {fullName} and their name and email from notes, memory and drafts. History on the account stays. This cannot be undone. Type their full name to confirm.
          </span>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            aria-label={`Type ${fullName} to confirm erasure`}
            autoComplete="off"
            className="h-11 w-full border border-line bg-paper px-3 text-[1rem] hover:border-ink-3 focus:border-ink focus:outline-none sm:text-body"
          />
        </label>
        <div className="flex items-center gap-3">
          <Button variant="signal" disabled={!match || busy} onClick={erase}>
            {busy ? "Erasing…" : "Erase person"}
          </Button>
          <span role="alert" className="text-small font-medium text-signal">{msg}</span>
        </div>
      </div>
    </>
  );
}
