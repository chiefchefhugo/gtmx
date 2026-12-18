"use client";

import Link from "next/link";
import { useState } from "react";
import { resolveReviewAction } from "@/app/(app)/_data/inbound-actions";
import { useToast } from "../ui/toast";
import type { ReviewRow } from "./types";

/**
 * stream: inbound. Review tray on Today: mail GTMx did not act on by itself, with the reason.
 * Nothing an email asks for (memory, dates, contact details) is applied until confirmed here.
 * Payment-detail requests are never applied: the row says to verify by phone.
 */
export function ReviewTray({ items }: { items: ReviewRow[] }) {
  const [gone, setGone] = useState<Set<string>>(new Set());
  const toast = useToast();
  const visible = items.filter((i) => !gone.has(i.id));

  const run = (r: ReviewRow, label: string, decision: { accept?: string[]; dismiss?: boolean }) => {
    setGone((s) => new Set(s).add(r.id));
    resolveReviewAction(r.id, decision)
      .then(() => toast({ message: label }))
      .catch(() => {
        setGone((s) => {
          const n = new Set(s);
          n.delete(r.id);
          return n;
        });
        toast({ message: "Not saved. Try again." });
      });
  };

  if (visible.length === 0) return null;
  const btn = "inline-flex h-11 items-center px-3 text-small text-ink-3 transition-colors duration-(--duration-quick) hover:text-ink";
  return (
    <ul aria-label="Mail waiting for review">
      {visible.slice(0, 5).map((r) => (
        <li key={r.id} className="flex flex-col gap-1 border-b border-rule px-3 pt-4 pb-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold">{r.accountId ? <Link href={`/accounts/${r.accountId}`} className="hover:underline">{r.org}</Link> : r.org}</span>
            <span className="truncate text-ink-3">· {r.subject} · {r.when}</span>
          </span>
          <span className="text-small text-ink-2">
            {r.suspicious && <span className="mr-2 border border-ink px-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase">Held</span>}
            {r.reason}
            {r.hiddenRemoved && <span className="text-ink-3"> · Hidden text removed</span>}
            {r.payment && <span className="font-semibold text-ink"> · Verify any bank change by phone</span>}
          </span>
          <span className="flex flex-wrap items-center">
            {r.accountId && (
              <button type="button" className={`${btn} pl-0 font-semibold text-ink`} onClick={() => run(r, "Logged without changes", { accept: [] })}>
                Log, change nothing
              </button>
            )}
            {r.accountId && r.safe.length > 0 && !r.suspicious && (
              <button type="button" className={btn} onClick={() => run(r, "Logged and applied", { accept: r.safe })}>
                Apply notes and dates
              </button>
            )}
            {r.contactChanges.map((c) => (
              <button key={c.field} type="button" className={btn} onClick={() => run(r, "Contact updated", { accept: [...(r.suspicious ? [] : r.safe), c.field] })}>
                {c.label}
              </button>
            ))}
            <button type="button" className={btn} onClick={() => run(r, "Deleted from GTMx", { dismiss: true })}>
              Delete
            </button>
          </span>
        </li>
      ))}
    </ul>
  );
}
