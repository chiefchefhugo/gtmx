import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Page } from "@/components/shell/page";
import { Hint } from "@/components/ui/hint";
import { Empty, EmptyLink, Section } from "@/components/ui/section";
import { getDb } from "@/server/db/client";
import { getAccount, getTimeline } from "@/server/queries/accounts";
import { hadHiddenText } from "@/server/security/inbound";
import { getStaleContacts } from "@/server/queries/freshness"; // people stream
import { LogCallButton } from "@/components/calls/launch"; // calls stream
import { getAccountStageHistory } from "@/server/queries/stageHistory"; // calls stream
import { STAGE_LABELS } from "@/lib/types"; // calls stream
import { bestFitForAccount } from "@/server/library/fit";
import { PrivacyControls } from "@/components/library/privacy-controls";
import { getAccountDrivers } from "@/server/drivers/account";

type Props = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const load = cache(async (id: string) => (UUID.test(id) ? getAccount(await getDb(), id) : null));

const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric" });
const asDate = (d: Date | string) => fmt.format(d instanceof Date ? d : new Date(d));

const CHANNEL: Record<string, string> = { email: "Email", linkedin: "LinkedIn", call: "Call", meeting: "Meeting", note: "Note" };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: (await load(id))?.name ?? "Account" };
}

export default async function AccountPage({ params }: Props) {
  const { id } = await params;
  const a = await load(id);
  if (!a) notFound();
  const timeline = await getTimeline(await getDb(), id, { limit: 20 });
  const stale = await getStaleContacts(await getDb(), { accountId: id }); // people stream
  const staleBy = new Map(stale.map((x) => [x.contactId, x]));
  const stageHistory = await getAccountStageHistory(await getDb(), id, 12); // calls stream
  const fit = await bestFitForAccount(await getDb(), id); // library stream
  const drivers = (await getAccountDrivers(await getDb(), id)).slice(0, 5);
  const countries = [...new Set(a.locations.map((l) => l.country))];

  return (
    <Page index={2} section="Accounts · Dossier" meta={[a.industry, a.hqCountry].filter(Boolean).join(" · ") || undefined}>
      <header className="flex flex-col gap-4">
        <Link href="/accounts" className="micro self-start hover:text-ink">
          ← Accounts
        </Link>
        <h1 className="max-w-5xl font-display text-[3rem] leading-[0.92] font-semibold tracking-[-0.045em] sm:text-[5.5rem]">{a.name}</h1>
        {/* calls stream: entry points */}
        <div className="flex flex-wrap gap-3">
          <LogCallButton accountId={a.id} accountName={a.name} className="bg-ink text-paper hover:bg-ink-2" />
          <Link href={`/accounts/${a.id}/brief`} className="inline-flex h-11 items-center border border-ink px-4 font-semibold transition-colors duration-(--duration-quick) hover:bg-ink hover:text-paper">
            Pre-call brief
          </Link>
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-5 border-b border-rule pb-6 sm:grid-cols-4">
        <Fact label="Owner" hint="Account owner on your team" value={a.owner?.name ?? "Unassigned"} />
        <Fact label="Operates in" hint="HQ and subsidiaries" value={countries.join(", ") || a.hqCountry || "Unknown"} />
        <Fact label="Size" value={a.sizeBand ?? (a.employeeCount ? `${a.employeeCount} people` : "Unknown")} />
        <Fact label="Status" value={a.status.charAt(0).toUpperCase() + a.status.slice(1)} />
      </dl>

      {/* library stream: best product for this account */}
      {fit && (
        <p className="-mt-4 max-w-4xl border-b border-rule pb-6 text-[1.125rem] leading-snug">
          <span className="micro mr-3">Best fit</span>
          <Link href="/settings/library" className="font-semibold underline decoration-rule underline-offset-4 hover:decoration-ink">
            {fit.product.name}
          </Link>{" "}
          <span className="text-ink-2">— because {fit.reasons.join("; ")}.</span>
        </p>
      )}

      <div className="flex flex-wrap gap-10 lg:gap-12">
        <div className="flex min-w-0 flex-[2_1_32rem] flex-col gap-10">
          <Section id="why-now" title="Why now" aside={<Link href="/settings/drivers" className="flex min-h-11 items-center hover:text-ink">Business drivers</Link>}>
            {drivers.length === 0 ? (
              <Empty action={<EmptyLink href="/settings/drivers">Business drivers</EmptyLink>}>No reason to write yet. A driver that fits this company, or a note of a recent event, will show here.</Empty>
            ) : (
              <ul>
                {drivers.map((d) => (
                  <li key={d.kind + d.id} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-4 border-b border-rule py-3">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.1em]">{d.date ? asDate(d.date) : "Ongoing"}</span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="micro">{d.label}</span>
                      <span className="font-semibold">{d.whyNow}</span>
                      {d.phase && <span className="text-small text-ink-3">{d.phase}{d.confidence === "to_confirm" ? " · to confirm" : ""}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {(a.keyDates.length > 0 || a.openTasks.length > 0) && (
            <Section id="next" title="Coming up">
              <ul>
                {a.keyDates.map((k) => (
                  <li key={k.id} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-4 border-b border-rule py-3">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.1em]">{asDate(k.date)}</span>
                    <span>{k.reason}</span>
                  </li>
                ))}
                {a.openTasks.map((t) => (
                  <li key={t.id} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-4 border-b border-rule py-3">
                    <span className="text-small font-semibold uppercase tracking-[0.04em] text-ink-3">{t.dueAt ? asDate(t.dueAt) : "Open"}</span>
                    <span>{t.title}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section id="timeline" title="Timeline" aside="Every touch, newest first">
            {timeline.items.length === 0 ? (
              <Empty action={<EmptyLink href={a.contacts[0] ? `/drafts/new?contactId=${a.contacts[0].id}` : "/drafts/new"}>Write the first message</EmptyLink>}>Nothing logged yet. Every email, call and note will appear here, newest first.</Empty>
            ) : (
              <ol className="stagger">
                {timeline.items.map((t, i) => (
                  <li
                    key={t.id}
                    style={{ "--i": i } as React.CSSProperties}
                    className="grid grid-cols-[6rem_minmax(0,1fr)] gap-4 border-b border-rule py-4"
                  >
                    <span className="flex flex-col">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.1em]">{CHANNEL[t.channel] ?? t.channel}</span>
                      <span className="text-small text-ink-3">{asDate(t.occurredAt)}</span>
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-semibold">
                        {t.subject ?? (t.direction === "inbound" ? "Reply received" : "Sent")}
                        {t.contacts.length > 0 && (
                          <span className="font-normal text-ink-3"> · {t.contacts.map((c) => c.fullName).join(", ")}</span>
                        )}
                      </span>
                      {(t.summary ?? t.body) && <span className="line-clamp-2 text-ink-2">{t.summary ?? t.body}</span>}
                      {/* stream: inbound. Quiet marker: the sanitiser removed hidden text before any AI read it. */}
                      {(hadHiddenText(t.inboundSecurity) || t.needsReview) && (
                        <span className="text-[11px] font-semibold tracking-[0.08em] text-ink-3 uppercase">
                          {[hadHiddenText(t.inboundSecurity) ? "Hidden text removed" : null, t.needsReview ? "In review" : null].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Section>
        </div>

        <aside className="flex min-w-0 flex-[1_1_18rem] flex-col gap-10">
          <Section id="people" title="People" aside={a.contacts.length}>
            {a.contacts.length === 0 ? (
              <Empty action={<EmptyLink href="/import">Import people</EmptyLink>}>No contacts yet. Add the people you would write to, with an email address.</Empty>
            ) : (
              <ul>
                {a.contacts.slice(0, 12).map((c) => (
                  <li key={c.id} className="flex flex-col border-b border-rule">
                    <div className="flex items-center justify-between gap-3 py-2.5">
                    <span className="flex min-w-0 flex-col">
                      <span className={c.status === "active" ? "font-semibold" : "font-semibold text-ink-3 line-through"}>
                        {c.fullName}
                        {staleBy.has(c.id) && (
                          <Hint label={staleBy.get(c.id)!.label} className="relative ml-2 inline-flex align-middle">
                            <span className="border border-rule px-1.5 text-[10px] font-semibold tracking-[0.1em] text-ink-3 uppercase no-underline">Check</span>
                          </Hint>
                        )}
                      </span>
                      <span className="text-small text-ink-3">{[c.title, c.language?.toUpperCase()].filter(Boolean).join(" · ")}</span>
                    </span>
                    {/* drafts stream: entry point into the Letter */}
                    {c.status === "active" && !c.doNotContact && (
                      <Hint label={`Write to ${c.firstName ?? c.fullName}`}>
                        <Link
                          href={`/drafts/new?contactId=${c.id}`}
                          className="inline-flex h-11 shrink-0 items-center px-2 text-[11px] font-semibold tracking-[0.08em] text-ink-2 uppercase hover:text-ink"
                        >
                          Draft →
                        </Link>
                      </Hint>
                    )}
                    </div>
                    <PrivacyControls contactId={c.id} fullName={c.fullName} />
                  </li>
                ))}
              </ul>
            )}
          </Section>
          {/* people stream: contact freshness queue */}
          {stale.length > 0 && (
            <Section id="check" title="Check these people" aside="Likely out of date">
              <ul>
                {stale.map((x) => (
                  <li key={x.contactId} className="flex flex-col gap-0.5 border-b border-rule py-2.5">
                    <span className="font-semibold">{x.name}</span>
                    <span className="text-small text-ink-3">{[x.title, x.label].filter(Boolean).join(" · ")}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {stageHistory.length > 0 && (
            <Section id="stages" title="Stage history" size="micro">
              <ol>
                {stageHistory.map((h) => (
                  <li key={h.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 border-b border-rule py-2.5 text-small">
                    <span className="text-ink-3 tabular">{asDate(h.at)}</span>
                    <span>
                      {h.fromStage ? `${STAGE_LABELS[h.fromStage]} → ` : ""}
                      <span className="font-semibold">{STAGE_LABELS[h.toStage]}</span>
                      {h.reason && <span className="text-ink-3"> · {h.reason}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            </Section>
          )}
          {a.locations.length > 0 && (
            <Section id="where" title="Entities">
              <ul>
                {a.locations.map((l) => (
                  <li key={l.id} className="flex justify-between gap-4 border-b border-rule py-2.5">
                    <span className="min-w-0 truncate">{l.entityName ?? a.name}</span>
                    <span className="text-small text-ink-3">
                      {l.country} · {l.type === "hq" ? "HQ" : l.type}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </aside>
      </div>
    </Page>
  );
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  // The hint wraps the label text, not the <dt>, so the <dl> stays valid (dt/dd direct in a div).
  return (
    <div className="flex flex-col gap-1">
      <dt className="micro">{hint ? <Hint label={hint}>{label}</Hint> : label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}
