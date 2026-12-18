"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import type { StripRow } from "@/server/mandates/next";
import { Hint } from "../ui/hint";
import { Section } from "../ui/section";

const date = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const host = (u: string) => new URL(u).hostname.replace(/^www\./, "");
const away = (d: number) => (d === 0 ? "Today" : d < 60 ? `${d} days` : d < 730 ? `${Math.round(d / 30.4)} months` : `${(d / 365.25).toFixed(1)} years`);

/**
 * Typographic bar chart: accounts by country, ordered by the next e-invoicing deadline.
 * Bar length = accounts; the nearest deadline is the only red. A click filters the ledger.
 */
export function MandateStrip({ rows, active }: { rows: StripRow[]; active: string | null }) {
  const pathname = usePathname();
  const sp = useSearchParams();
  const [all, setAll] = useState(false);
  if (rows.length === 0) return null;
  const max = Math.max(...rows.map((r) => r.accounts));
  const shown = all ? rows : rows.slice(0, 8);

  const href = (code: string) => {
    const p = new URLSearchParams(sp.toString());
    if (active === code) p.delete("country");
    else p.set("country", code);
    return `${pathname}${p.size ? `?${p}` : ""}`;
  };

  return (
    <Section
      id="mandates"
      title="Mandate deadlines"
      aside={<span className="max-sm:hidden">Accounts by next country deadline</span>}
    >
      <ol>
        {shown.map((r, i) => {
          const near = i === 0;
          const sel = active === r.code;
          return (
            <li key={r.code} className="border-b border-rule">
              <Hint
                side="top"
                className="relative flex w-full"
                label={`${r.phase.label} · ${r.phase.confirmed ? "" : "to confirm · "}${host(r.phase.sourceUrl)} · checked ${r.lastChecked}`}
              >
                <Link
                  href={href(r.code)}
                  replace
                  scroll={false}
                  aria-current={sel ? "true" : undefined}
                  className={`row-mark grid min-h-11 w-full grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 px-3 py-2 md:grid-cols-[12rem_minmax(0,1fr)_3.5rem_13rem_minmax(0,1.4fr)] ${sel ? "bg-wash" : ""}`}
                >
                  <span className="font-display text-[1.375rem] leading-none font-semibold tracking-[-0.02em] md:text-[1.75rem]">
                    {r.code}
                    <span className="ml-2 hidden text-small font-medium tracking-normal text-ink-3 md:inline">{r.name}</span>
                  </span>
                  <span aria-hidden className="block h-3 max-md:col-start-2 md:h-4">
                    <span
                      className={`block h-full origin-left ${near ? "bg-signal" : "bg-ink"}`}
                      style={{ width: `${Math.max(2, (r.accounts / max) * 100)}%` }}
                    />
                  </span>
                  <span className="text-right text-body font-semibold tabular max-md:col-start-3 md:col-start-3" aria-label={`${r.accounts} accounts`}>
                    {r.accounts.toLocaleString("en-GB")}
                  </span>
                  <span className={`tabular whitespace-nowrap text-small font-semibold max-md:col-span-2 max-md:col-start-2 md:text-body ${near ? "text-signal" : ""}`}>
                    {date.format(new Date(r.phase.date))}
                    <span className="ml-2 font-normal text-ink-3">{away(r.daysAway)}</span>
                  </span>
                  <span className="truncate text-small text-ink-3 max-md:col-span-2 max-md:col-start-2">
                    {r.phase.label}
                    {!r.phase.confirmed && <span className="ml-1.5 border border-line px-1 text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-ink-2">To confirm</span>}
                  </span>
                </Link>
              </Hint>
            </li>
          );
        })}
      </ol>
      <div className="flex items-center justify-between gap-4 pt-3 text-small text-ink-3">
        <span>Dates from public sources, last checked {rows[0].lastChecked}. Click a country to filter.</span>
        {rows.length > 8 && (
          <button type="button" onClick={() => setAll((v) => !v)} className="flex h-11 items-center font-semibold text-ink hover:underline">
            {all ? "Show fewer" : `Show all ${rows.length}`}
          </button>
        )}
      </div>
    </Section>
  );
}
