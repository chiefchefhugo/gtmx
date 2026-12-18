"use client";

import { useState } from "react";

/** Copies the teammate's public request link. The token is fetched on click so it never sits in page HTML. */
export function CopyRequestLink({ teammateId }: { teammateId: string }) {
  const [label, setLabel] = useState("Copy request link");
  async function copy() {
    try {
      const res = await fetch("/api/team");
      const { items } = (await res.json()) as { items: { id: string; requestLinkToken: string | null }[] };
      let token = items.find((m) => m.id === teammateId)?.requestLinkToken;
      if (!token) {
        // No link yet: create one.
        const made = await fetch(`/api/team/${teammateId}/rotate-link`, { method: "POST" });
        token = ((await made.json()) as { requestLinkToken: string | null }).requestLinkToken;
      }
      if (!token) throw new Error("no token");
      await navigator.clipboard.writeText(`${window.location.origin}/r/${token}`);
      setLabel("Link copied");
    } catch {
      setLabel("Could not copy");
    }
    window.setTimeout(() => setLabel("Copy request link"), 2000);
  }
  return (
    <button
      type="button"
      onClick={copy}
      aria-live="polite"
      className="inline-flex h-11 w-fit items-center text-small font-semibold text-ink-2 underline underline-offset-4 hover:text-ink"
    >
      {label}
    </button>
  );
}
