import Link from "next/link";
import type { Suggestion } from "./types";
import { Empty } from "../ui/section";

/** Worth a message now: three to five accounts, each with one line on why. */
export function Suggestions({ items }: { items: Suggestion[] }) {
  if (items.length === 0) return <Empty>No one stands out right now.</Empty>;
  return (
    <div className="stagger grid grid-cols-1 gap-4 pt-4 md:grid-cols-3">
      {items.map((r, i) => (
        <article
          key={r.id}
          style={{ "--i": i } as React.CSSProperties}
          className="flex min-h-48 flex-col gap-3 border border-rule p-5 transition-colors duration-(--duration-quick) hover:border-ink"
        >
          <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-signal">{r.signal}</span>
          <span className="flex flex-col gap-0.5">
            <Link href={`/accounts/${r.accountId}`} className="font-display text-lg font-semibold tracking-[-0.01em] hover:text-signal">
              {r.org}
            </Link>
            <span className="text-ink-3">{r.who}</span>
          </span>
          <span className="flex-1 text-ink-2">{r.why}</span>
          <Link
            href={`/drafts/new?account=${r.accountId}`}
            className="group/cta flex items-center gap-1.5 font-semibold hover:text-signal"
          >
            Draft message
            <span aria-hidden className="transition-transform duration-(--duration-quick) ease-(--ease-out) group-hover/cta:translate-x-1">
              →
            </span>
          </Link>
        </article>
      ))}
    </div>
  );
}
