import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LogCallButton } from "@/components/calls/launch";
import { Page } from "@/components/shell/page";
import { getDb } from "@/server/db/client";
import { getPreCallBrief, type PreCallBrief } from "@/server/calls/brief";
import { isUuid } from "@/server/http";
import { STAGE_LABELS } from "@/lib/types";
import { isDemoMode, recordMilestone } from "@/server/onboarding/state"; // onboarding stream

export const metadata: Metadata = { title: "Pre-call brief" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ contactId?: string }> };

const TZ = "Europe/London";
const dayFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const shortFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric", month: "short" });
const isoFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const CHANNEL: Record<string, string> = { email: "Email", linkedin: "LinkedIn", call: "Call", meeting: "Meeting", note: "Note" };

function Card({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <section aria-label={label} className={`flex min-w-0 flex-col gap-3 border-t border-ink pt-3 ${className}`}>
      <h2 className="micro">{label}</h2>
      {children}
    </section>
  );
}

/** One screen, 30 seconds: who, why now, last touches, open questions, an opener, the deal. */
export default async function BriefPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { contactId } = await searchParams;
  if (!isUuid(id)) notFound();
  const db = await getDb();
  const b: PreCallBrief | null = await getPreCallBrief(db, id, { contactId: isUuid(contactId) ? contactId : null });
  if (!b) notFound();
  if (isDemoMode()) await recordMilestone(db, "precall_brief"); // onboarding stream: ticks "Open a pre-call brief"
  const m = b.whyNow.driver;

  return (
    <Page index={2} section="Accounts · Pre-call brief" meta={[b.account.industry, b.account.hqCountry].filter(Boolean).join(" · ") || undefined}>
      <header className="flex flex-col gap-4">
        <Link href={`/accounts/${b.account.id}`} className="micro flex h-11 items-center self-start hover:text-ink">
          ← {b.account.name}
        </Link>
        <h1 className="font-display text-[2.5rem] leading-[0.95] font-semibold tracking-[-0.04em] sm:text-[4rem]">{b.account.name}</h1>
        <div className="flex flex-wrap gap-3">
          <LogCallButton accountId={b.account.id} accountName={b.account.name} contactId={b.who?.contactId} className="bg-ink text-paper hover:bg-ink-2">
            Log this call
          </LogCallButton>
          {b.who?.phone && (
            <a href={`tel:${b.who.phone.replace(/[^+\d]/g, "")}`} className="inline-flex h-11 items-center border border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
              Call {b.who.phone}
            </a>
          )}
        </div>
      </header>

      <aside aria-label="Suggested opener" className="flex flex-col gap-3 bg-ink p-5 text-paper sm:p-7">
        <span className="micro text-signal-on-ink">Open with</span>
        <p className="font-display text-[1.375rem] leading-[1.2] font-semibold tracking-[-0.02em] sm:text-[1.75rem]">{b.opener}</p>
      </aside>

      <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">
        <Card label="Who">
          {b.who ? (
            <>
              <p className="font-display text-[1.5rem] leading-tight font-semibold tracking-[-0.02em]">{b.who.name}</p>
              <p className="text-ink-2">{b.who.title ?? "Role not recorded"}</p>
              <dl className="grid grid-cols-[5rem_minmax(0,1fr)] gap-y-1 text-small">
                <dt className="text-ink-3">Language</dt>
                <dd className="font-semibold">{b.who.language ? { en: "English", fi: "Finnish", sv: "Swedish", other: "Other" }[b.who.language] : "Unknown"}</dd>
                {b.who.email && (
                  <>
                    <dt className="text-ink-3">Email</dt>
                    <dd className="truncate">{b.who.email}</dd>
                  </>
                )}
              </dl>
              {b.who.othersCount > 0 && (
                <Link href={`/accounts/${b.account.id}#people`} className="flex h-11 items-center text-small font-semibold text-ink-2 hover:text-ink">
                  {b.who.othersCount} other {b.who.othersCount === 1 ? "person" : "people"} here →
                </Link>
              )}
            </>
          ) : (
            <p className="text-ink-3">No contact on file. Add one from the account page.</p>
          )}
        </Card>

        <Card label="Why now">
          {m ? (
            <>
              <p className="flex items-baseline gap-3">
                <span className="font-display text-[2.25rem] leading-none font-semibold tracking-[-0.03em] tabular">{isoFmt.format(new Date(`${m.date}T00:00:00Z`))}</span>
                <span className="text-small text-ink-3 tabular">{m.daysAway <= 0 ? "in force" : `${m.daysAway} days`}</span>
              </p>
              <p>
                <span className="micro mr-2">{m.label}</span>
                <span className="font-semibold">{m.name}</span>
                {m.phase && <>: {m.phase}</>}
                {!m.confirmed && <span className="text-ink-3"> (to confirm)</span>}
              </p>
            </>
          ) : (
            <p className="text-ink-3">No upcoming business driver for this account. Add one in Settings → Business drivers.</p>
          )}
          {b.whyNow.otherDrivers.map((line) => (
            <p key={line} className="border-t border-rule pt-2 text-ink-2">
              {line}
            </p>
          ))}
          {b.whyNow.triggers.map((t) => (
            <p key={t.title + t.date} className="border-t border-rule pt-2 text-ink-2">
              {t.title}
              {t.date && <span className="text-ink-3"> · {isoFmt.format(new Date(`${t.date}T00:00:00Z`))}</span>}
            </p>
          ))}
          {b.whyNow.keyDates.map((k) => (
            <p key={k.date + k.reason} className="border-t border-rule pt-2 text-ink-2">
              <span className="font-semibold tabular">{isoFmt.format(new Date(`${k.date}T00:00:00Z`))}</span> · {k.reason}
            </p>
          ))}
        </Card>

        <Card label="Last three touches">
          {b.touches.length === 0 ? (
            <p className="text-ink-3">Nothing logged yet. This is a first call.</p>
          ) : (
            <ol>
              {b.touches.map((t) => (
                <li key={t.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 border-b border-rule py-2.5 last:border-b-0">
                  <span className="flex flex-col">
                    <span className="text-[11px] font-semibold tracking-[0.1em] uppercase">{CHANNEL[t.channel] ?? t.channel}</span>
                    <span className="text-small text-ink-3 tabular">{shortFmt.format(t.at)}</span>
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="font-semibold">{t.headline}</span>
                    {t.summary && <span className="line-clamp-2 text-ink-2">{t.summary}</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card label="Open questions">
          {b.open.length === 0 ? (
            <p className="text-ink-3">No open questions or objections on record.</p>
          ) : (
            <ul>
              {b.open.map((o) => (
                <li key={o} className="border-b border-rule py-2.5 last:border-b-0">
                  {o}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card label="Meeting and deal" className="md:col-span-2">
          {b.opportunity ? (
            <div className="grid gap-x-10 gap-y-4 md:grid-cols-2">
              <div className="flex flex-col gap-1">
                <p className="font-display text-[1.5rem] leading-tight font-semibold tracking-[-0.02em]">{STAGE_LABELS[b.opportunity.stage]}</p>
                {b.opportunity.meetingAt && (
                  <p className="tabular">
                    {dayFmt.format(b.opportunity.meetingAt)}, {timeFmt.format(b.opportunity.meetingAt)} UK
                  </p>
                )}
                {b.opportunity.nextStep && <p className="text-ink-2">Next: {b.opportunity.nextStep}</p>}
                <Link href="/pipeline" className="flex h-11 items-center text-small font-semibold text-ink-2 hover:text-ink">
                  Open pipeline →
                </Link>
              </div>
              <StageTrail history={b.history} />
            </div>
          ) : (
            <p className="text-ink-3">No open meeting or opportunity. A booked meeting from the call note creates one.</p>
          )}
        </Card>
      </div>
    </Page>
  );
}

function StageTrail({ history }: { history: PreCallBrief["history"] }) {
  if (history.length === 0) return null;
  return (
    <ol className="flex flex-col">
      {history.slice(0, 5).map((h) => (
        <li key={h.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 border-b border-rule py-2 text-small last:border-b-0">
          <span className="text-ink-3 tabular">{shortFmt.format(h.at)}</span>
          <span>
            {h.fromStage ? `${STAGE_LABELS[h.fromStage]} → ` : ""}
            <span className="font-semibold">{STAGE_LABELS[h.toStage]}</span>
            {h.reason && <span className="text-ink-3"> · {h.reason}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
