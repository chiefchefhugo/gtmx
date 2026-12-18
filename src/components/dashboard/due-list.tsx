"use client";

import Link from "next/link";
import { useState } from "react";
import { markDone, snooze, undoDue, type DueUndo } from "@/app/(app)/_data/actions";
import { useToast } from "../ui/toast";
import type { DueItem } from "./types";
import { Hint } from "../ui/hint";
import { Empty, EmptyLink } from "../ui/section";

const tagStyle: Record<DueItem["tag"], string> = {
  Overdue: "text-ink", // polish stream: red stays for the date numeral and the ink panel on Today (three reds a page)
  Warm: "text-ink",
  Promised: "text-ink-3",
  Nurture: "text-ink-3",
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
  const toast = useToast();
  const visible = items.filter((i) => !gone.has(i.id));

  const restore = (id: string) => {
    const drop = (s: Set<string>) => {
      const n = new Set(s);
      n.delete(id);
      return n;
    };
    setGone(drop);
    setLeaving(drop);
  };

  // Optimistic: slide out now, persist in the background, slide back if it fails.
  // quality stream: a toast confirms the save and offers Undo, which puts the row back.
  const act = (id: string, label: string, run: () => Promise<{ ok: boolean; undo?: DueUndo }>) => {
    setLeaving((s) => new Set(s).add(id));
    const hide = window.setTimeout(() => setGone((s) => new Set(s).add(id)), 220);
    run()
      .then((r) => {
        if (!r.ok) throw new Error("not saved");
        const undo = r.undo;
        toast({
          message: label,
          action: undo
            ? {
                label: "Undo",
                run: async () => {
                  restore(id);
                  const back = await undoDue(undo).catch(() => ({ ok: false }));
                  if (!back.ok) toast({ message: "Could not undo" });
                },
              }
            : undefined,
        });
      })
      .catch(() => {
        window.clearTimeout(hide);
        restore(id);
        toast({ message: "Not saved. Try again." });
      });
  };
  const done = (id: string, who: string) => act(id, `Done: ${who}`, () => markDone(id));
  const later = (id: string, who: string) => act(id, `Snoozed ${who} for a week`, () => snooze(id, 7));

  if (visible.length === 0) return <Empty action={<EmptyLink href="/drafts/new">Write to someone new</EmptyLink>}>Nothing due. Promised dates and replies you owe will land here.</Empty>;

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
            className="row-mark grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-4 px-3 py-4 sm:grid-cols-[4.75rem_minmax(0,1fr)_auto] sm:gap-5"
          >
            <span className="flex flex-col leading-none text-ink">
              <span className="font-display text-[1.625rem] font-semibold tracking-[-0.03em] tabular">{d.big}</span>
              <span className={`mt-1 text-[11px] font-semibold tracking-[0.1em] uppercase ${d.overdue ? "text-ink" : "text-ink-3"}`}>{d.unit}</span>
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate font-semibold">
                {d.who} {d.org && <span className="font-normal text-ink-3">· {d.org}</span>}
              </span>
              <span className="text-ink-2">{d.what}</span>
            </span>
            {!compact && (
              <Hint label={tagHint[d.tag]} className="relative hidden sm:inline-flex">
                <span className={`text-[11px] font-semibold tracking-[0.08em] whitespace-nowrap uppercase ${tagStyle[d.tag]}`}>{d.tag}</span>
              </Hint>
            )}
          </Link>
          <span className="absolute top-1/2 right-0 flex bg-hover -translate-y-1/2 opacity-0 transition-opacity duration-(--duration-quick) group-hover:opacity-100 focus-within:opacity-100 max-sm:hidden">
            <Hint label="Snooze a week">
              <button
                type="button"
                onClick={() => later(d.id, d.who)}
                aria-label={`Snooze ${d.who} for a week`}
                className="flex size-9 items-center justify-center text-ink-3 transition-[color,transform] duration-(--duration-quick) hover:text-ink active:scale-90"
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
                onClick={() => done(d.id, d.who)}
                aria-label={`Mark ${d.who} done`}
                className="flex size-9 items-center justify-center text-ink-3 transition-[color,transform] duration-(--duration-quick) hover:text-ink active:scale-90"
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
