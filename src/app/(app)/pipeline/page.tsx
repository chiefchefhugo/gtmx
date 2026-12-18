import type { Metadata } from "next";
import Link from "next/link";
import { Page } from "@/components/shell/page";
import { Hint } from "@/components/ui/hint";
import { OwnerBadge } from "@/components/ui/owner";
import { Empty, EmptyLink } from "@/components/ui/section";
import { getDb } from "@/server/db/client";
import { getPipeline } from "@/server/queries/pipeline";
import { listTeammates } from "@/server/queries/team";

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

/** 05 Pipeline: a chart. Big stage numerals with proportional bars, conversion between stages, quiet board below. */
export default async function PipelinePage() {
  const db = await getDb();
  const [board, team] = await Promise.all([getPipeline(db), listTeammates(db)]);
  const meName = team.find((t) => t.isMe)?.name;
  const counts = COLUMNS.map((c) => board[c.key].length);
  const max = Math.max(1, ...counts);
  const open = counts.slice(0, 4).reduce((n, c) => n + c, 0);
  const openValue = COLUMNS.slice(2, 4)
    .flatMap((c) => board[c.key])
    .reduce((n, o) => n + (o.sizeEstimate ? Number(o.sizeEstimate) : 0), 0);
  // Share of deals that reached a stage and went on to the next one or beyond.
  const reached = counts.map((_, i) => counts.slice(i).reduce((n, c) => n + c, 0));

  return (
    <Page index={5} section="Pipeline" meta={`${open} in play · ${board.won.length} won · ${board.lost.length} lost`}>
      <section aria-labelledby="chart" className="flex flex-col gap-8">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <h1 id="chart" className="font-display text-[3.5rem] leading-[0.95] font-semibold tracking-[-0.04em] lg:text-[4.5rem]">
            Stages
          </h1>
          <span className="flex items-baseline gap-3">
            <span className="micro">Open value</span>
            <span className="font-display text-[2rem] font-semibold tracking-[-0.03em] tabular">{money(String(openValue), "EUR") ?? "€0"}</span>
          </span>
        </div>
        <div className="flex flex-wrap gap-y-8">
          {COLUMNS.map((c, i) => (
            <div key={c.key} className="flex min-w-0 flex-[1_1_11rem] items-stretch">
              <div className="flex min-w-0 flex-1 flex-col gap-3.5">
                <span
                  className={`font-display text-[4.5rem] leading-[0.85] font-semibold tracking-[-0.04em] tabular lg:text-[6rem] ${c.key === "won" ? "text-signal" : ""}`}
                >
                  {counts[i]}
                </span>
                <Hint label={c.hint} className="relative inline-flex self-start">
                  <span className="micro">{c.label}</span>
                </Hint>
                <span aria-hidden className="block h-3 bg-wash">
                  <span
                    className={`block h-3 origin-left animate-[gtmx-grow_var(--duration-slow)_var(--ease-out)_both] ${c.key === "won" ? "bg-signal" : "bg-ink"}`}
                    style={{ width: `${(counts[i] / max) * 100}%` }}
                  />
                </span>
              </div>
              {i < COLUMNS.length - 1 && (
                <Hint label="Moved on to a later stage" className="relative flex w-16 shrink-0 flex-col items-center justify-center gap-0.5 pb-10 max-sm:hidden">
                  <span className="font-display text-[0.9375rem] font-semibold tabular">
                    {reached[i] ? Math.round((reached[i + 1] / reached[i]) * 100) : 0}%
                  </span>
                  <span aria-hidden className="text-ink-3">→</span>
                </Hint>
              )}
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="board" className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between border-b border-ink pb-3">
          <h2 id="board" className="font-display text-[1.375rem] font-semibold tracking-[-0.02em]">
            Board
          </h2>
        </div>
        {open + board.won.length + board.lost.length === 0 && (
          <Empty action={<EmptyLink href="/">Open Today</EmptyLink>}>
            No deals
          </Empty>
        )}
        <div className="-mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-4 sm:mx-0 sm:px-0 lg:grid lg:grid-cols-5 lg:overflow-visible">
          {COLUMNS.map((c) => (
            <section key={c.key} aria-label={c.label} className="flex w-[78vw] max-w-80 shrink-0 snap-start flex-col gap-2 bg-warm p-3 sm:w-72 lg:w-auto lg:max-w-none">
              <span className="micro px-1 pb-1">
                {c.label} · {board[c.key].length}
              </span>
              <ul className="stagger flex flex-col gap-2">
                {board[c.key].map((o, i) => (
                  <li key={o.id} style={{ "--i": i } as React.CSSProperties}>
                    <Link
                      href={`/accounts/${o.accountId}`}
                      className="row-mark flex flex-col gap-1 border border-rule bg-paper px-3 py-2.5 hover:bg-paper"
                    >
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="truncate font-semibold">{o.accountName}</span>
                        {o.sizeEstimate && <span className="shrink-0 text-small font-semibold tabular">{money(o.sizeEstimate, o.currency)}</span>}
                      </span>
                      <span className="flex items-center justify-between gap-3 text-small text-ink-3">
                        <span className="truncate">
                          {[o.contactName, o.meetingAt ? day.format(o.meetingAt) : null].filter(Boolean).join(" · ")}
                        </span>
                        <OwnerBadge name={o.ownerName} me={!!meName && o.ownerName === meName} size="xs" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </section>
    </Page>
  );
}
