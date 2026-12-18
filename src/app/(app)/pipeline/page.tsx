import type { Metadata } from "next";
import Link from "next/link";
import { Page } from "@/components/shell/page";
import { Hint } from "@/components/ui/hint";
import { getDb } from "@/server/db/client";
import { getPipeline } from "@/server/queries/pipeline";

export const metadata: Metadata = { title: "Pipeline" };

const COLUMNS = [
  { key: "booked", label: "Booked", hint: "Meeting in the diary" },
  { key: "held", label: "Held", hint: "Call happened, no deal yet" },
  { key: "opportunity", label: "Opportunity", hint: "Real interest shown" },
  { key: "proposal", label: "Proposal", hint: "Offer sent" },
  { key: "won", label: "Won", hint: "Signed" },
] as const;

const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short" });
const money = (v: string | null, cur: string | null) =>
  v ? new Intl.NumberFormat("en-GB", { style: "currency", currency: cur ?? "EUR", maximumFractionDigits: 0, notation: "compact" }).format(Number(v)) : null;

/** One board, five columns, one line per deal. Lost deals are counted, not shown. */
export default async function PipelinePage() {
  const board = await getPipeline(await getDb());
  const open = COLUMNS.slice(0, 4).reduce((n, c) => n + board[c.key].length, 0);
  return (
    <Page eyebrow={`${open} open · ${board.won.length} won · ${board.lost.length} lost`} title="Pipeline">
      <div className="-mx-5 flex snap-x snap-mandatory gap-6 overflow-x-auto px-5 pb-4 sm:mx-0 sm:px-0 lg:grid lg:grid-cols-5 lg:overflow-visible">
        {COLUMNS.map((c) => (
          <section key={c.key} aria-labelledby={`col-${c.key}`} className="flex w-[78vw] max-w-80 shrink-0 snap-start flex-col sm:w-72 lg:w-auto lg:max-w-none">
            <div className="flex items-baseline justify-between border-b border-ink pb-3">
              <Hint label={c.hint}>
                <h2 id={`col-${c.key}`} className={`eyebrow ${c.key === "won" ? "text-signal" : ""}`}>
                  {c.label}
                </h2>
              </Hint>
              <span className="tabular text-small text-ink-3">{board[c.key].length}</span>
            </div>
            <ul className="stagger">
              {board[c.key].map((o, i) => (
                <li key={o.id} style={{ "--i": i } as React.CSSProperties}>
                  <Link
                    href={`/accounts/${o.accountId}`}
                    className="flex flex-col gap-0.5 border-b border-rule px-1 py-3 transition-colors duration-(--duration-quick) hover:bg-hover"
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate font-semibold">{o.accountName}</span>
                      {o.meetingAt && <span className="shrink-0 tabular text-small text-ink-3">{day.format(o.meetingAt)}</span>}
                    </span>
                    {o.contactName && <span className="truncate text-small text-ink-3">{[o.contactName, o.contactTitle].filter(Boolean).join(", ")}</span>}
                    {(o.nextStep || o.sizeEstimate) && (
                      <span className="truncate text-ink-2">
                        {[money(o.sizeEstimate, o.currency), o.nextStep].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Page>
  );
}
