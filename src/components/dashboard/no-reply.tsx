"use client";

import Link from "next/link";
import { useState } from "react";
import { snoozeNoReplyAction, stopNoReplyAction, undoNoReplyAction } from "@/app/(app)/_data/inbound-actions";
import { useToast } from "../ui/toast";
import type { NoReplyRow } from "./types";

/**
 * stream: inbound. No reply: emails of yours with no answer past the gap.
 * Same ledger as Follow-ups (big numeral, one line each). No red here: waiting is not late.
 * "Follow up" opens the Letter, which drafts only then (no AI credit spent in advance).
 */
export function NoReplyList({ items }: { items: NoReplyRow[] }) {
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const toast = useToast();
  const visible = items.filter((i) => !gone.has(i.id));

  const back = (id: string) => {
    const drop = (s: Set<string>) => {
      const n = new Set(s);
      n.delete(id);
      return n;
    };
    setGone(drop);
    setLeaving(drop);
  };

  const act = (r: NoReplyRow, label: string, run: () => Promise<{ ok: boolean }>) => {
    setLeaving((s) => new Set(s).add(r.id));
    const hide = window.setTimeout(() => setGone((s) => new Set(s).add(r.id)), 220);
    run()
      .then((res) => {
        if (!res.ok) throw new Error("not saved");
        toast({
          message: label,
          action: {
            label: "Undo",
            run: async () => {
              back(r.id);
              const u = await undoNoReplyAction(r.id).catch(() => ({ ok: false }));
              if (!u.ok) toast({ message: "Could not undo" });
            },
          },
        });
      })
      .catch(() => {
        window.clearTimeout(hide);
        back(r.id);
        toast({ message: "Not saved. Try again." });
      });
  };

  if (visible.length === 0) return null;
  return (
    <ul className="stagger" aria-label="Emails without a reply">
      {visible.map((r, i) => (
        <li key={r.id} style={{ "--i": i } as React.CSSProperties} className={`border-b border-rule ${leaving.has(r.id) ? "row-exit" : ""}`}>
          <div className="grid grid-cols-[4rem_minmax(0,1fr)] items-start gap-4 px-3 pt-4 sm:grid-cols-[4.75rem_minmax(0,1fr)] sm:gap-5">
            <span className="flex flex-col leading-none text-ink">
              <span className="font-display text-[1.625rem] font-semibold tracking-[-0.03em] tabular">{r.days}</span>
              <span className="mt-1 text-[11px] font-semibold tracking-[0.1em] text-ink-3 uppercase" title="Working days since sent">days</span>
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <Link href={`/accounts/${r.accountId}`} className="truncate font-semibold hover:underline">
                {r.who} <span className="font-normal text-ink-3">· {r.org}</span>
              </Link>
              <span className="flex min-w-0 gap-2 text-small">
                <span className="truncate text-ink-2">{r.subject}</span>
                <span className="shrink-0 text-ink-3 tabular">{r.sent}</span>
              </span>
            </span>
          </div>
          <div className="flex flex-wrap items-center pb-2 pl-3 sm:pl-[6.75rem]">
            <Link href={r.href} className="inline-flex h-11 items-center pr-3 font-semibold text-ink underline-offset-4 hover:underline">
              Follow up
            </Link>
            <button
              type="button"
              onClick={() => act(r, `Snoozed ${r.who} for 3 days`, () => snoozeNoReplyAction(r.id, r.interactionId))}
              className="inline-flex h-11 items-center px-2 text-small text-ink-3 sm:px-3 transition-colors duration-(--duration-quick) hover:text-ink"
            >
              Snooze 3d
            </button>
            <button
              type="button"
              onClick={() => act(r, `Stopped reminders for ${r.who}`, () => stopNoReplyAction(r.id, r.interactionId))}
              className="inline-flex h-11 items-center px-2 text-small text-ink-3 sm:px-3 transition-colors duration-(--duration-quick) hover:text-ink"
            >
              Stop
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
