import type { Metadata } from "next";
import Link from "next/link";
import { initials } from "@/components/dashboard/view";
import { Monogram } from "@/components/dashboard/team-requests";
import { CopyRequestLink } from "@/components/request/copy-link";
import { Page } from "@/components/shell/page";
import { Empty, EmptyLink } from "@/components/ui/section";
import { getDb } from "@/server/db/client";
import { listTeamWithRequests } from "@/server/queries/team";

export const metadata: Metadata = { title: "Team" };

const due = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short" });

/** 04 Team: a roster. One column per account owner, large square monogram, big count. */
export default async function TeamPage() {
  const team = (await listTeamWithRequests(await getDb()))
    .filter((m) => !m.isMe)
    .sort((a, b) => b.requests.length - a.requests.length);
  const total = team.reduce((n, t) => n + t.requests.length, 0);
  return (
    <Page index={4} section="Team" meta={`${team.length} people · ${total} open`}>
      {team.length === 0 ? (
        <Empty action={<EmptyLink href="/import">Import accounts</EmptyLink>}>No teammates</Empty>
      ) : (
        <div className="grid grid-cols-1 gap-x-10 gap-y-14 md:grid-cols-2 xl:grid-cols-3">
          {team.map((t, ti) => (
            <section key={t.id} aria-labelledby={`tm-${t.id}`} className="flex min-w-0 flex-col">
              <div className="flex flex-col gap-4 border-b border-ink pb-5">
                <div className="flex items-start justify-between gap-3">
                  <Monogram initials={initials(t.name)} filled={ti === 0} size="lg" />
                  <span className="font-display text-[4rem] leading-[0.9] font-semibold tracking-[-0.04em] tabular">{t.requests.length}</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <h2 id={`tm-${t.id}`} className="font-display text-[1.375rem] font-semibold tracking-[-0.02em]">
                    {t.name}
                  </h2>
                  {t.role && <span className="text-small text-ink-3">{t.role}</span>}
                  <CopyRequestLink teammateId={t.id} />
                </div>
              </div>
              {t.requests.length === 0 ? (
                <Empty>Nothing open</Empty>
              ) : (
                <ul className="stagger">
                  {t.requests.map((r, i) => (
                    <li key={r.id} style={{ "--i": i } as React.CSSProperties}>
                      <Link
                        href={r.accountId ? `/accounts/${r.accountId}` : "/team"}
                        className="row-mark flex flex-col gap-1 border-b border-rule px-3 py-4"
                      >
                        <span className="font-semibold">{r.title}</span>
                        {r.accountName && !r.title.includes(r.accountName) && (
                          <span className="text-small font-semibold text-ink-2">{r.accountName}</span>
                        )}
                        {r.context && <span className="truncate text-small text-ink-3">{r.context}</span>}
                        <span className="flex items-center gap-2 pt-1 text-small text-ink-3 tabular">
                          {r.dueAt ? due.format(r.dueAt) : "No date"}
                          {r.source === "request_link" && (
                            <span className="inline-flex h-5 items-center border border-line px-1.5 text-[10px] leading-none font-semibold tracking-[0.04em] uppercase">Link</span>
                          )}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </Page>
  );
}
