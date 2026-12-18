"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** Settings: replay the welcome tour, and bring the demo guide back after hiding it. */
export function WelcomeLinks({ demo }: { demo: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState("");
  const cls = "flex min-h-11 items-center font-semibold text-ink underline-offset-4 hover:underline";
  return (
    <div className="flex flex-wrap items-center gap-x-6 border-t border-rule pt-3">
      <Link href="/welcome?replay=1" className={cls}>
        Replay the welcome tour
      </Link>
      {demo && (
        <button
          type="button"
          className={cls}
          onClick={async () => {
            const r = await fetch("/api/onboarding", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "demo_restore" }) });
            setMsg(r.ok ? "The demo strip is back on Today." : "Could not do that. Try again.");
            if (r.ok) router.refresh();
          }}
        >
          Show the demo guide
        </button>
      )}
      <span role="status" aria-live="polite" className="text-small text-ink-2">
        {msg}
      </span>
    </div>
  );
}
