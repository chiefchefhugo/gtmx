import { countryLabel } from "@/server/campaigns/constants";
import type { Results } from "./types";

const pct = (x: number) => `${Math.round(x * 100)}%`;

/**
 * Results: three big figures, then one typographic bar per country. The grey bar is the
 * accounts in the queue, ink is what was sent; replies and meetings are counted beside it.
 */
export function CampaignResults({ results }: { results: Results }) {
  const max = Math.max(1, ...results.byCountry.map((c) => c.accounts));
  const figures = [
    { label: "Sent", value: results.sent, note: `of ${results.total} in the queue${results.skipped ? ` · ${results.skipped} skipped` : ""}` },
    { label: "Replies", value: results.replied, note: results.sent ? `${pct(results.replyRate)} of sent` : "None sent yet" },
    { label: "Meetings", value: results.meetings, note: results.opportunities ? `${results.opportunities} ${results.opportunities === 1 ? "opportunity" : "opportunities"} opened` : "Logged or opened after the send" },
  ];
  return (
    <div className="flex flex-col gap-12">
      <dl className="grid grid-cols-3 border-t border-ink">
        {figures.map((f, i) => (
          <div key={f.label} className={`flex min-w-0 flex-col gap-1.5 pt-4 ${i ? "border-l border-rule pl-4 sm:pl-6" : ""}`}>
            <dt className="micro">{f.label}</dt>
            <dd className="font-display text-[3rem] leading-[0.9] font-semibold tracking-[-0.04em] tabular sm:text-[5rem]">{f.value}</dd>
            <dd className="text-small text-ink-3">{f.note}</dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="by-country" className="flex flex-col">
        <div className="flex items-baseline justify-between border-b border-ink pb-3">
          <h2 id="by-country" className="font-display text-[1.375rem] font-semibold tracking-[-0.02em]">
            By country
          </h2>
          <span className="flex items-center gap-4 text-small text-ink-3">
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="size-2 bg-ink" />
              Sent
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="size-2 bg-bar-4" />
              In queue
            </span>
          </span>
        </div>
        {results.byCountry.length === 0 ? (
          <p className="py-4 text-small text-ink-3">Nothing in the queue.</p>
        ) : (
          <ol>
            {results.byCountry.map((c) => (
              <li key={c.country ?? "none"} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 border-b border-rule py-3 md:grid-cols-[12rem_minmax(0,1fr)_16rem]">
                <span className="truncate font-display text-[1.125rem] font-semibold tracking-[-0.015em]">{countryLabel(c.country)}</span>
                <span aria-hidden className="relative block h-3 max-md:col-span-2 max-md:row-start-2">
                  <span className="absolute inset-y-0 left-0 bg-bar-4" style={{ width: `${(c.accounts / max) * 100}%` }} />
                  <span className="absolute inset-y-0 left-0 origin-left bg-ink transition-transform duration-300 ease-(--ease-out)" style={{ width: `${(c.sent / max) * 100}%` }} />
                </span>
                <span className="text-right text-small text-ink-2 tabular">
                  <span className="font-semibold text-ink">{c.sent}</span> of {c.accounts} sent · {c.replied} {c.replied === 1 ? "reply" : "replies"}
                  {c.meetings > 0 && ` · ${c.meetings} ${c.meetings === 1 ? "meeting" : "meetings"}`}
                </span>
              </li>
            ))}
          </ol>
        )}
        <p className="pt-3 text-small text-ink-3">A reply is any message from the account after the send, out-of-office notes aside. Meetings count once per account.</p>
      </section>
    </div>
  );
}
