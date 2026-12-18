import "./brief.css";
import type { BriefAccount, OwnerBrief } from "@/server/queries/briefs";
import { channelLabel, fmtDay, fmtShort, periodLabel, requestStatus, stageLabel } from "./format";

/** Cover lists at most this many accounts so it stays on one page. */
const COVER_MAX = 12;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="brief-block flex flex-col gap-2 border-t border-ink pt-2">
      <h3 className="micro">{title}</h3>
      {children}
    </section>
  );
}

function AccountPage({ a, n, total, owner }: { a: BriefAccount; n: number; total: number; owner: string }) {
  return (
    <article className="brief-page brief-account" aria-label={a.name}>
      <header className="flex items-baseline justify-between gap-4 pb-6">
        <span className="micro">
          {String(n).padStart(2, "0")} / {String(total).padStart(2, "0")} · {owner}
        </span>
        <span className="micro">
          {cap(a.status)}
          {a.hqCountry ? ` · ${a.hqCountry}` : ""}
        </span>
      </header>
      <h2 className="font-display text-[2.25rem] leading-none font-semibold tracking-[-0.03em]">{a.name}</h2>

      <div className="mt-8 flex flex-col gap-6">
        <Block title="What happened">
          {a.interactions.length === 0 ? (
            <p className="text-ink-3">No logged contact in this period.</p>
          ) : (
            <ul className="flex flex-col">
              {a.interactions.map((i) => (
                <li key={i.id} className="brief-item grid grid-cols-[4.5rem_1fr] gap-3 border-b border-rule py-1.5">
                  <span className="tabular text-ink-3">{fmtShort(i.at)}</span>
                  <span>
                    <span className="font-semibold">{channelLabel(i.channel)}</span>
                    {i.direction === "inbound" ? " from them" : i.direction === "outbound" ? " from us" : ""}
                    {": "}
                    {i.summary || i.subject || "(no subject)"}
                  </span>
                </li>
              ))}
              {a.interactionCount > a.interactions.length && (
                <li className="py-1.5 text-ink-3">and {a.interactionCount - a.interactions.length} more</li>
              )}
            </ul>
          )}
        </Block>

        {a.opportunities.length > 0 && (
          <Block title="Meetings and opportunities">
            <ul className="flex flex-col">
              {a.opportunities.map((o) => (
                <li key={o.id} className="brief-item flex flex-wrap justify-between gap-x-4 border-b border-rule py-1.5">
                  <span className="font-semibold">{stageLabel(o.stage)}</span>
                  <span className="text-ink-2">
                    {o.meetingAt && `Meeting ${fmtShort(o.meetingAt)}`}
                    {o.meetingAt && o.changedInPeriod && " · "}
                    {o.changedInPeriod && `Moved ${fmtShort(o.updatedAt)}`}
                  </span>
                </li>
              ))}
            </ul>
          </Block>
        )}

        {a.requests.length > 0 && (
          <Block title="Your requests">
            <ul className="flex flex-col">
              {a.requests.map((r) => (
                <li key={r.id} className="brief-item flex flex-wrap justify-between gap-x-4 border-b border-rule py-1.5">
                  <span>{r.title}</span>
                  <span className="text-ink-2">
                    {requestStatus(r.status)}
                    {r.dueAt && ` · due ${fmtShort(r.dueAt)}`}
                  </span>
                </li>
              ))}
            </ul>
          </Block>
        )}

        <Block title="Next steps">
          {a.nextSteps.length === 0 ? (
            <p className="text-ink-3">None scheduled.</p>
          ) : (
            <ul className="flex flex-col">
              {a.nextSteps.map((s, i) => (
                <li key={i} className="brief-item grid grid-cols-[4.5rem_1fr] gap-3 border-b border-rule py-1.5">
                  <span className="tabular text-ink-3">{s.dueAt ? fmtShort(s.dueAt) : "No date"}</span>
                  <span>{s.title}</span>
                </li>
              ))}
            </ul>
          )}
        </Block>
      </div>
    </article>
  );
}

/** "Print" signature: A4 sheet, red top band, cover-style header, one page per account. */
export function BriefSheet({ brief, preparedBy = "Hugo" }: { brief: OwnerBrief; preparedBy?: string }) {
  const total = brief.accounts.length;
  return (
    <div className="brief-sheet">
      <section className="brief-page brief-cover" aria-label="Cover">
        <div className="brief-band" aria-hidden />
        <p className="micro">Account update brief</p>
        <h1 className="mt-6 font-display text-[3.25rem] leading-[0.92] font-semibold tracking-[-0.045em] sm:text-[4.75rem]">{brief.owner.name}</h1>
        <dl className="mt-10 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-ink pt-3 sm:grid-cols-3">
          <div>
            <dt className="micro">Period</dt>
            <dd className="tabular mt-1 font-semibold">{periodLabel(brief)}</dd>
          </div>
          <div>
            <dt className="micro">Prepared by</dt>
            <dd className="mt-1 font-semibold">{preparedBy}</dd>
          </div>
          <div>
            <dt className="micro">Accounts</dt>
            <dd className="tabular mt-1 font-semibold">
              {brief.totalAccounts === 0 ? "None owned" : `${total} of ${brief.totalAccounts} with news`}
            </dd>
          </div>
        </dl>
        <h2 className="micro mt-12 border-b border-ink pb-2">In this brief</h2>
        {total === 0 ? (
          <p className="py-4 text-ink-3">No activity on these accounts in this period.</p>
        ) : (
          <ol className="flex flex-col">
            {brief.accounts.slice(0, COVER_MAX).map((a, i) => (
              <li key={a.id} className="brief-item flex items-baseline justify-between gap-4 border-b border-rule py-2">
                <span>
                  <span className="tabular mr-3 text-ink-3">{String(i + 1).padStart(2, "0")}</span>
                  <span className="font-semibold">{a.name}</span>
                </span>
                <span className="text-ink-3">
                  {a.interactionCount} {a.interactionCount === 1 ? "touch" : "touches"}
                </span>
              </li>
            ))}
            {total > COVER_MAX && <li className="py-2 text-ink-3">and {total - COVER_MAX} more, one page each</li>}
          </ol>
        )}
        <p className="brief-foot micro mt-auto pt-10">Generated {fmtDay(new Date().toISOString())}</p>
      </section>
      {brief.accounts.map((a, i) => (
        <AccountPage key={a.id} a={a} n={i + 1} total={total} owner={brief.owner.name} />
      ))}
    </div>
  );
}
