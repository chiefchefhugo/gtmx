"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import type { Dashboard } from "@/lib/types";
import { Empty, EmptyLink, Section } from "../ui/section";

type Hit = { kind: string; id: string; title: string; subtitle: string | null };

/** Pick a person: today's suggestions, or search everyone. */
export function ContactPicker({ suggested }: { suggested: Dashboard["suggested"] }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const ctl = new AbortController();
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(term)}&limit=12`, { signal: ctl.signal });
        const data = (await res.json()) as { items: Hit[] };
        setHits(data.items.filter((h) => h.kind === "contact"));
      } catch {
        /* aborted */
      }
    }, 180);
    return () => {
      ctl.abort();
      window.clearTimeout(t);
    };
  }, [q]);

  const searching = q.trim().length >= 2;

  return (
    <div className="flex max-w-3xl flex-col gap-10">
      <label className="flex flex-col gap-2">
        <span className="micro">Search people</span>
        <input
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            if (e.target.value.trim().length < 2) setHits([]);
          }}
          placeholder="Name or email"
          className="h-14 border-b border-ink bg-transparent font-display text-[1.5rem] font-semibold tracking-[-0.02em] outline-none placeholder:font-normal placeholder:text-ink-3"
        />
      </label>
      {searching ? (
        <Section id="results" title="People" size="micro">
          {hits.length === 0 ? (
            <Empty action={<EmptyLink href="/import">Import people</EmptyLink>}>No one matches. Try a surname or the start of an email address.</Empty>
          ) : (
            <ul className="stagger">
              {hits.map((h, i) => (
                <li key={h.id} style={{ "--i": i } as CSSProperties}>
                  <Link href={`/drafts/new?contactId=${h.id}`} className="row-mark flex items-baseline justify-between gap-4 border-b border-rule px-3 py-3.5">
                    <span className="min-w-0">
                      <span className="font-semibold">{h.title}</span> <span className="text-ink-3">{h.subtitle}</span>
                    </span>
                    <span className="micro shrink-0">Draft →</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
      ) : (
        <Section id="suggested" title="Worth a message today" aside="Most pressing first">
          {suggested.length === 0 ? (
            <Empty action={<EmptyLink href="/settings/drivers">Add a business driver</EmptyLink>}>No one stands out right now. Search above, or add a reason to write.</Empty>
          ) : (
            <ul className="stagger">
              {suggested.map((s, i) => (
                <li key={s.accountId} style={{ "--i": i } as CSSProperties}>
                  <Link href={`/drafts/new?contactId=${s.contactId}`} className="row-mark grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-3.5 border-b border-rule px-3 py-3.5">
                    <span className="pt-0.5 text-[11px] text-ink-3 tabular">{String(i + 1).padStart(2, "0")}</span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-semibold">
                        {s.contactName} <span className="font-normal text-ink-3">· {s.contactTitle}, {s.accountName}</span>
                      </span>
                      <span className="text-ink-2">{s.reason}</span>
                    </span>
                    <span className="micro pt-0.5">Draft →</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
    </div>
  );
}
