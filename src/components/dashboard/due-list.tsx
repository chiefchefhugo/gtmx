"use client";

import Link from "next/link";
import { useState } from "react";
import { markDone, snooze } from "@/app/(app)/_data/actions";
import type { DueItem } from "./types";
import { Hint } from "../ui/hint";
import { Empty } from "../ui/section";

const tagStyle: Record<DueItem["tag"], string> = {
  Overdue: "border-signal text-signal",
  Warm: "border-ink text-ink",
  Promised: "border-line text-ink-3",
  Nurture: "border-line text-ink-3",
};

const tagHint: Record<DueItem["tag"], string> = {
  Overdue: "Past the follow-up date",
  Warm: "They asked you back",
  Promised: "You said you would",
  Nurture: "Keep in touch",
};

/**
 * Due back: promised dates and overdue replies.
 * Done is optimistic: the row slides out at once, sync happens in the background.
 */
export function DueList({ items, compact = false }: { items: DueItem[]; compact?: boolean }) {
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const [gone, setGone] = useState<Set<string>>(new Set());
  const visible = items.filter((i) => !gone.has(i.id));

  // Optimistic: slide out now, persist in the background, slide back if it fails.
  const act = (id: string, run: () => Promise<{ ok: boolean }>) => {
    setLeaving((s) => new Set(s).add(id));
    const hide = window.setTimeout(() => setGone((s) => new Set(s).add(id)), 220);
    run()
      .then((r) => {
        if (!r.ok) throw new Error("not saved");
      })
      .catch(() => {
        window.clearTimeout(hide);
        const drop = (s: Set<string>) => {
          const n = new Set(s);
          n.delete(id);
          return n;
        };
        setGone(drop);
        setLeaving(drop);
      });
  };
  const done = (id: string) => act(id, () => markDone(id));
  const later = (id: string) => act(id, () => snooze(id, 7));

  if (visible.length === 0) return <Empty>Nothing due. Good place to be.</Empty>;

  return (
    <ul className="stagger">
      {visible.map((d, i) => (
        <li
          key={d.id}
          style={{ "--i": i } as React.CSSProperties}
          className={`group relative border-b border-rule ${leaving.has(d.id) ? "row-exit" : ""}`}
        >
          <Link
            href={`/accounts/${d.accountId}`}
            className={`grid items-center gap-3 px-1 py-4 transition-colors duration-(--duration-quick) hover:bg-hover sm:gap-5 ${
              compact ? "grid-cols-[4rem_minmax(0,1fr)]" : "grid-cols-[4rem_minmax(0,1fr)] sm:grid-cols-[5.5rem_minmax(0,1fr)_auto]"
            }`}
          >
            <span className={`text-small font-semibold uppercase tracking-[0.04em] ${d.overdue ? "text-signal" : "text-ink"}`}>
              {d.when}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate font-semibold">
                {d.who} <span className="font-normal text-ink-3">· {d.org}</span>
              </span>
              <span className="text-ink-2">{d.what}</span>
            </span>
            {!compact && (
              <Hint label={tagHint[d.tag]} className="relative hidden sm:inline-flex">
                <span className={`whitespace-nowrap border px-2 py-0.5 text-small ${tagStyle[d.tag]}`}>{d.tag}</span>
              </Hint>
            )}
          </Link>
          <span className="absolute top-1/2 right-0 flex bg-hover -translate-y-1/2 opacity-0 transition-opacity duration-(--duration-quick) group-hover:opacity-100 focus-within:opacity-100 max-sm:hidden">
            <Hint label="Snooze a week">
              <button
                type="button"
                onClick={() => later(d.id)}
                aria-label={`Snooze ${d.who} for a week`}
                className="flex size-9 items-center justify-center text-ink-3 hover:text-ink"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  <circle cx="12" cy="12" r="8" />
                  <path d="M12 8v4l3 2" />
                </svg>
              </button>
            </Hint>
            <Hint label="Mark done">
              <button
                type="button"
                onClick={() => done(d.id)}
                aria-label={`Mark ${d.who} done`}
                className="flex size-9 items-center justify-center text-ink-3 hover:text-ink"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              </button>
            </Hint>
          </span>
        </li>
      ))}
    </ul>
  );
}
