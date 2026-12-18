"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import type { StripRow } from "@/server/drivers/strip";
import { Hint } from "../ui/hint";
import { Section } from "../ui/section";

const date = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};
const away = (d: number) => (d === 0 ? "Today" : d < 60 ? `${d} days` : d < 730 ? `${Math.round(d / 30.4)} months` : `${(d / 365.25).toFixed(1)} years`);

/**
 * "What's driving decisions": a typographic bar chart of business drivers, ordered by the next
 * driver date (ongoing ones last). Bar length = accounts the driver applies to; the nearest date
 * is the only red. A click filters the ledger to those accounts.
 */
export function DriversStrip({ rows, active }: { rows: StripRow[]; active: string | null }) {
  const pathname = usePathname();
  const sp = useSearchParams();
  const [all, setAll] = useState(false);

  if (rows.length === 0) {
    return (
      <Section id="drivers" title="What's driving decisions">
        <p className="py-4 text-small text-ink-3">
          No business drivers match your accounts yet.{" "}
          <Link href="/settings/drivers" className="font-semibold text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">
            Add one in Settings
          </Link>
        </p>
      </Section>
    );
  }

  const max = Math.max(...rows.map((r) => r.accounts));
  const shown = all ? rows : rows.slice(0, 8);
  const checked = rows.map((r) => r.lastChecked).filter((x): x is string => !!x).sort().pop();
  const firstDated = rows.findIndex((r) => r.date !== null);

  const href = (id: string) => {
    const p = new URLSearchParams(sp.toString());
    if (active === id) p.delete("driver");
    else p.set("driver", id);
    return `${pathname}${p.size ? `?${p}` : ""}`;
  };

  return (
    <Section id="drivers" title="What's driving decisions" aside={<span className="max-sm:hidden">Accounts by next driver date</span>}>
      <ol>
        {shown.map((r, i) => {
          const near = i === firstDated;
          const sel = active === r.id;
          const tip = [r.phase ?? r.name, r.confidence === "to_confirm" ? "to confirm" : null, r.sourceUrl ? host(r.sourceUrl) : null, r.lastChecked ? `checked ${r.lastChecked}` : null]
            .filter(Boolean)
            .join(" · ");
          return (
            <li key={r.id} className="flex border-b border-rule">
              <Hint side="top" className="relative flex min-w-0 flex-1" label={tip}>
                <Link
                  href={href(r.id)}
                  replace
                  scroll={false}
                  aria-current={sel ? "true" : undefined}
                  className={`row-mark grid min-h-11 w-full grid-cols-1 items-center gap-x-4 gap-y-1 px-3 py-2.5 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_3.5rem_12rem_minmax(0,1.3fr)] md:gap-y-0.5 ${sel ? "bg-wash" : ""}`}
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="micro truncate">{r.label}</span>
                    <span className="truncate font-display text-[1.1875rem] leading-tight font-semibold tracking-[-0.02em] md:text-[1.3125rem]">{r.name}</span>
                  </span>
                  <span aria-hidden className="block h-3 max-md:h-2 md:h-4">
                    <span className={`block h-full origin-left ${near ? "bg-signal" : "bg-ink"}`} style={{ width: `${Math.max(2, (r.accounts / max) * 100)}%` }} />
                  </span>
                  <span className="text-right text-body font-semibold tabular max-md:hidden md:col-start-3" aria-label={`${r.accounts} accounts`}>
                    {r.accounts.toLocaleString("en-GB")}
                  </span>
                  <span className="tabular whitespace-nowrap text-small font-semibold md:text-body">
                    {r.date ? date.format(new Date(r.date)) : "Ongoing"}
                    {r.daysAway !== null && <span className="ml-2 font-normal text-ink-3">{away(r.daysAway)}</span>}
                    {/* polish stream: on a phone the count joins this line, so the right edge holds only Reach. */}
                    <span className="font-normal text-ink-3 md:hidden"> · {r.accounts.toLocaleString("en-GB")} accounts</span>
                  </span>
                  <span className="truncate text-small text-ink-3">
                    {r.phase ?? r.description ?? ""}
                    {r.confidence === "to_confirm" && (
                      <span className="ml-1.5 border border-line px-1 text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-ink-2">To confirm</span>
                    )}
                  </span>
                </Link>
              </Hint>
              {/* stream: campaigns. Reach every account this driver affects. */}
              <Link
                href={`/campaigns/new?driver=${r.id}`}
                className="flex min-h-11 shrink-0 items-center px-3 text-small font-semibold text-ink-3 transition-colors duration-(--duration-quick) hover:bg-hover hover:text-ink"
              >
                Reach<span className="sr-only"> every account {r.name} affects</span> →
              </Link>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-3 text-small text-ink-3">
        <span>
          {checked ? `Sources last checked ${checked}. ` : ""}Click a driver to filter.{" "}
          <Link href="/settings/drivers" className="font-semibold text-ink-2 underline decoration-rule underline-offset-4 hover:text-ink hover:decoration-ink">
            Edit drivers
          </Link>
        </span>
        {rows.length > 8 && (
          <button type="button" onClick={() => setAll((v) => !v)} className="flex h-11 items-center font-semibold text-ink hover:underline">
            {all ? "Show fewer" : `Show all ${rows.length}`}
          </button>
        )}
      </div>
    </Section>
  );
}
