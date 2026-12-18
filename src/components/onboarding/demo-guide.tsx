"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { trackMilestone } from "./track";
import "./onboarding.css";

type Item = { id: string; title: string; hint: string; href: string; done: boolean };
type Checklist = { items: Item[]; done: number; total: number };
export type DemoShell = { dismissed: boolean; accounts: number };

async function api(body: unknown) {
  await fetch("/api/onboarding", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

/**
 * Demo workspace guide (GTMX_DEMO=1 only): one quiet strip on Today, and the "Try this" sheet.
 * The six steps tick from the database (see src/server/onboarding/checklist.ts), so they survive a
 * new device. Nothing here is red: the strip is information, not an alarm.
 */
export function DemoGuide({ demo }: { demo: DemoShell }) {
  const pathname = usePathname();
  const [dismissed, setDismissed] = useState(demo.dismissed);
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Checklist | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/onboarding", { cache: "no-store" });
      if (!r.ok) return;
      const j = (await r.json()) as { demo: { enabled: boolean; dismissed?: boolean; checklist?: Checklist } };
      if (j.demo.checklist) setList(j.demo.checklist);
      if (typeof j.demo.dismissed === "boolean") setDismissed(j.demo.dismissed);
    } catch {
      /* the strip still works without a count */
    }
  }, []);

  // Fresh ticks whenever he comes back to a screen, and when the sheet opens.
  useEffect(() => {
    void refresh();
  }, [pathname, open, refresh]);
  useEffect(() => {
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  // "Open the next best move": a click on a link inside the black panel on Today.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.('aside[aria-label="Next best move"] a')) trackMilestone("next_move");
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Sheet: Escape closes, focus moves in and comes back.
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    sheet.current?.querySelector<HTMLElement>("button, a")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "Tab" && sheet.current) {
        const f = Array.from(sheet.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])"));
        if (!f.length) return;
        const a = document.activeElement;
        if (e.shiftKey && a === f[0]) (e.preventDefault(), f[f.length - 1].focus());
        else if (!e.shiftKey && a === f[f.length - 1]) (e.preventDefault(), f[0].focus());
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      (opener.current ?? prev)?.focus?.();
    };
  }, [open]);

  const count = list ? `${list.done} of ${list.total}` : null;

  return (
    <>
      {pathname === "/" && !dismissed && (
        <div role="region" aria-label="Demo workspace" className="border-b border-rule bg-warm print:hidden">
          <div className="mx-auto flex min-h-11 w-full max-w-[85rem] items-center gap-x-4 px-5 text-small text-ink-2 max-lg:pr-24 sm:px-8 lg:px-10">
            {/* polish stream: one line on a 393px phone ("Demo · AI simulated"), the full sentence from sm up. */}
            <p className="min-w-0 flex-1 truncate py-2 whitespace-nowrap">
              <span className="font-semibold text-ink">
                Demo<span className="max-sm:hidden"> workspace</span>
              </span>
              <span className="max-sm:hidden"> · {demo.accounts.toLocaleString("en-GB")} invented accounts</span> · AI simulated
            </p>
            <button
              ref={opener}
              type="button"
              onClick={() => setOpen(true)}
              aria-haspopup="dialog"
              className="flex h-11 shrink-0 items-center gap-2 font-semibold text-ink underline-offset-4 hover:underline"
            >
              Try this{count && <span className="font-normal text-ink-3 tabular max-sm:hidden">{count}</span>}
            </button>
            <button
              type="button"
              onClick={() => {
                setDismissed(true);
                void api({ action: "demo_dismiss" });
              }}
              aria-label="Hide the demo strip"
              className="-mr-3 flex size-11 shrink-0 items-center justify-center text-ink-3 hover:text-ink"
            >
              <span aria-hidden className="text-[1.25rem] leading-none">×</span>
            </button>
          </div>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-[85] flex items-end justify-center sm:items-center print:hidden">
          <button type="button" aria-label="Close" tabIndex={-1} onClick={() => setOpen(false)} className="absolute inset-0 bg-ink/40" />
          <div
            ref={sheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby="try-this-h"
            className="guide-sheet relative flex max-h-[88dvh] w-full flex-col overflow-y-auto bg-paper pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_8px_32px_rgba(0,0,0,0.18)] sm:max-w-lg"
          >
            <div className="flex items-start justify-between gap-4 border-b border-ink px-5 pt-5 pb-3 sm:px-6">
              <div className="flex flex-col gap-1">
                <span className="micro tabular">Demo · {count ?? "six steps"}</span>
                <h2 id="try-this-h" className="font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.03em]">
                  Try this
                </h2>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="-mr-3 flex h-11 items-center px-3 font-semibold text-ink-2 hover:text-ink">
                Close
              </button>
            </div>
            <ol className="flex flex-col px-5 sm:px-6">
              {(list?.items ?? []).map((it, n) => (
                <li key={it.id} className="flex items-start gap-4 border-b border-rule py-3.5">
                  <span
                    aria-hidden
                    className={`mt-0.5 flex size-6 shrink-0 items-center justify-center border text-[13px] font-semibold ${it.done ? "border-ink bg-ink text-paper" : "border-line text-ink-3"}`}
                  >
                    {it.done ? "✓" : n + 1}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className={`font-semibold ${it.done ? "text-ink-3 line-through decoration-1" : ""}`}>
                      {it.title}
                      {it.done && <span className="sr-only"> (done)</span>}
                    </span>
                    {!it.done && <span className="text-small text-ink-3">{it.hint}</span>}
                  </div>
                  {!it.done && (
                    <Link href={it.href} onClick={() => setOpen(false)} className="flex h-11 shrink-0 items-center px-1 font-semibold underline-offset-4 hover:underline">
                      Go
                    </Link>
                  )}
                </li>
              ))}
              {!list && <li className="py-6 text-ink-3">Loading…</li>}
            </ol>
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-3 sm:px-6">
              <p className="text-small text-ink-3">
                {list && list.done === list.total ? "All six done. That is the whole loop." : "Steps tick by themselves as you do them."}
              </p>
              <Button
                variant="quiet"
                onClick={async () => {
                  await api({ action: "demo_restart" });
                  void refresh();
                }}
              >
                Start over
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
