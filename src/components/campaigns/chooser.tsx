import Link from "next/link";
import type { ReactNode } from "react";
import { countryLabel } from "@/server/campaigns/constants";
import type { AudienceOptions } from "@/server/campaigns/options";
import { DRIVER_SIZE_BANDS } from "@/server/drivers/constants";
import { Section } from "../ui/section";

const date = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const away = (d: number) => (d === 0 ? "today" : d === 1 ? "tomorrow" : d < 60 ? `in ${d} days` : d < 730 ? `in ${Math.round(d / 30.4)} months` : `in ${(d / 365.25).toFixed(1)} years`);

const when = (d: { date: string | null; daysAway: number | null }) => (d.date ? `${date.format(new Date(d.date))} · ${away(d.daysAway ?? 0)}` : "Ongoing");

function Chip({ name, value, children, checked }: { name: string; value: string; children: ReactNode; checked?: boolean }) {
  return (
    <label className="relative inline-flex min-h-11 cursor-pointer items-center gap-1.5 border border-line px-3 text-small font-medium text-ink-2 transition-colors duration-(--duration-quick) hover:border-ink hover:text-ink has-checked:border-ink has-checked:bg-ink has-checked:text-paper has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink">
      <input type="checkbox" name={name} value={value} defaultChecked={checked} className="sr-only" />
      {children}
    </label>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="micro pb-2.5">{label}</legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

/**
 * Start a campaign: from a business driver (the usual way) or from a custom audience. The filter is
 * a plain GET form, so the preview is a shareable URL and works before any script loads.
 */
export function CampaignChooser({ options, error }: { options: AudienceOptions; error?: string | null }) {
  const max = Math.max(1, ...options.drivers.map((d) => d.accounts));
  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-14">
      <Section id="from-driver" title="From a business driver" aside={<span className="max-sm:hidden">Nearest date first</span>}>
        {options.drivers.length === 0 ? (
          <p className="py-4 text-small text-ink-3">
            No driver matches your accounts yet.{" "}
            <Link href="/settings/drivers" className="font-semibold text-ink underline decoration-rule underline-offset-4">
              Add one in Settings
            </Link>
          </p>
        ) : (
          <ol className="stagger">
            {options.drivers.map((d, i) => (
              <li key={d.id} className="border-b border-rule" style={{ "--i": i } as React.CSSProperties}>
                <Link
                  href={d.campaign ? `/campaigns/${d.campaign.id}` : `/campaigns/new?driver=${d.id}`}
                  className="row-mark grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-3 py-3"
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    {/* polish stream: the date moves to the count line on a phone, so the label never cuts it off. */}
                    <span className="micro truncate">
                      {d.label}
                      <span className="max-sm:hidden"> · {when(d)}</span>
                    </span>
                    <span className="truncate font-display text-[1.25rem] leading-tight font-semibold tracking-[-0.02em]">{d.name}</span>
                  </span>
                  <span className="text-right text-small font-semibold whitespace-nowrap">{d.campaign ? (d.campaign.status === "paused" ? "Paused →" : "Running →") : "Reach →"}</span>
                  <span aria-hidden className="col-span-2 flex items-center gap-3">
                    <span className="block h-1.5 flex-1">
                      <span className="block h-full bg-ink" style={{ width: `${Math.max(2, (d.accounts / max) * 100)}%` }} />
                    </span>
                  </span>
                  <span className="sr-only">{d.accounts} accounts</span>
                  <span aria-hidden className="col-span-2 -mt-1 text-[11px] text-ink-3 tabular">
                    {d.accounts.toLocaleString("en-GB")} {d.accounts === 1 ? "account" : "accounts"}
                    <span className="sm:hidden"> · {when(d)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Section id="custom" title="Custom audience" size="title" aside="Any mix">
        <form action="/campaigns/new" method="get" className="flex flex-col gap-7 pt-5">
          {error && <p className="border-l-2 border-ink pl-3 text-small text-ink">{error}</p>}
          {options.countries.length > 0 && (
            <Group label="Country">
              {options.countries.map((c) => (
                <Chip key={c.code} name="country" value={c.code}>
                  {countryLabel(c.code)} <span className="font-normal tabular">{c.n}</span>
                </Chip>
              ))}
            </Group>
          )}
          {options.industries.length > 0 && (
            <Group label="Industry">
              {options.industries.map((x) => (
                <Chip key={x.name} name="industry" value={x.name}>
                  {x.name}
                </Chip>
              ))}
            </Group>
          )}
          <Group label="Size (staff)">
            {DRIVER_SIZE_BANDS.map((s) => (
              <Chip key={s} name="size" value={s}>
                {s}
              </Chip>
            ))}
          </Group>
          <div className="grid gap-7 sm:grid-cols-2">
            <Group label="Status">
              <Chip name="status" value="prospect">
                Prospect
              </Chip>
              <Chip name="status" value="engaged">
                Engaged
              </Chip>
            </Group>
            <Group label="Only">
              <Chip name="starred" value="1">
                Starred
              </Chip>
            </Group>
          </div>
          {options.owners.length > 1 && (
            <Group label="Owner">
              {options.owners.map((o) => (
                <Chip key={o.id} name="owner" value={o.id}>
                  {o.isMe ? "Me" : o.name}
                </Chip>
              ))}
            </Group>
          )}
          <div className="flex flex-wrap items-center gap-4 border-t border-rule pt-5">
            <button type="submit" className="inline-flex h-11 items-center bg-ink px-5 font-semibold text-paper transition-transform duration-(--duration-quick) hover:bg-ink-2 active:scale-[0.98]">
              Preview the audience
            </button>
            <span className="text-small text-ink-3">Nothing is written until you start.</span>
          </div>
        </form>
      </Section>
    </div>
  );
}
