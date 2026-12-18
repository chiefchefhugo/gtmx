import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { DraftLedger } from "@/components/drafts/draft-list";
import { toDTO, type DraftGroups } from "@/components/drafts/types";
import { Page } from "@/components/shell/page";
import { ButtonLink } from "@/components/ui/button";
import { Empty, EmptyLink, Section } from "@/components/ui/section";
import { getDb } from "@/server/db/client";
import { listDrafts } from "@/server/drafting/queries";
import { suggestContacts } from "@/server/queries/dashboard";

export const metadata: Metadata = { title: "Drafts" };

export default async function DraftsPage() {
  const db = await getDb();
  const now = new Date();
  const [groups, suggested] = await Promise.all([listDrafts(db, now).then((g) => toDTO<DraftGroups>(g)), suggestContacts(db, now, 5)]);
  const open = groups.needsReview.length + groups.ready.length;
  const nothing = open === 0 && groups.sent.length === 0;
  const writeTo = suggested.filter((s) => s.contactId);

  return (
    <Page
      index={3}
      section="Drafts · Studio"
      meta={`${open} in progress · ${groups.sent.length} sent this week`}
      title="Drafts"
      actions={
        <ButtonLink href="/drafts/new" variant="primary">
          New draft
        </ButtonLink>
      }
    >
      <div className="flex flex-wrap gap-10 lg:gap-14">
        <div className="flex min-w-0 flex-[2_1_36rem] flex-col gap-12">
          {nothing ? (
            <section aria-labelledby="empty" className="flex flex-col gap-4 border-t border-ink pt-6">
              <h2 id="empty" className="max-w-xl font-display text-[2rem] leading-[1.05] font-semibold tracking-[-0.03em]">
                Nothing in progress. Here is who is worth a message today.
              </h2>
              <p className="max-w-xl text-ink-2">Pick a person and GTMx writes a first draft from what it knows about the account. You review it and send it yourself.</p>
            </section>
          ) : (
            <>
              <Section id="review" title="Needs review" aside={groups.needsReview.length || undefined}>
                {groups.needsReview.length ? <DraftLedger rows={groups.needsReview} now={now} /> : <Empty action={<EmptyLink href="/drafts/new">Start a draft</EmptyLink>}>Nothing waiting for review. New drafts land here until you approve them.</Empty>}
              </Section>
              <Section id="ready" title="Ready" aside={groups.ready.length || "Approved, not sent"}>
                {groups.ready.length ? <DraftLedger rows={groups.ready} now={now} /> : <Empty>Nothing ready. Press R on a draft when you are happy with it.</Empty>}
              </Section>
              <Section id="sent" title="Sent this week" aside={groups.sent.length || undefined}>
                {groups.sent.length ? <DraftLedger rows={groups.sent} now={now} sent /> : <Empty action={<EmptyLink href="/">Open Today</EmptyLink>}>Nothing sent in the last seven days. Mark a draft as sent after you send it from Outlook.</Empty>}
              </Section>
            </>
          )}
        </div>

        <aside className={`flex min-w-0 flex-col gap-4 ${nothing ? "flex-[2_1_36rem]" : "flex-[1_1_18rem]"}`}>
          <Section id="write-to" title="Write to" size={nothing ? "title" : "micro"} aside="Most pressing first">
            {writeTo.length === 0 ? (
              <Empty action={<EmptyLink href="/accounts">Browse accounts</EmptyLink>}>No one stands out right now. Pick someone from an account page.</Empty>
            ) : (
              <ul className="stagger">
                {writeTo.map((s, i) => (
                  <li key={s.accountId} style={{ "--i": i } as CSSProperties}>
                    <Link
                      href={`/drafts/new?contactId=${s.contactId}`}
                      className="row-mark grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-3 border-b border-rule px-3 py-3.5"
                    >
                      <span className="pt-0.5 text-[11px] text-ink-3 tabular">{String(i + 1).padStart(2, "0")}</span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-semibold">
                          {s.contactName} <span className="font-normal text-ink-3">· {s.accountName}</span>
                        </span>
                        <span className="text-small text-ink-2">{s.reason}</span>
                      </span>
                      <span className="pt-0.5 text-[11px] font-semibold tracking-[0.08em] text-ink-3 uppercase">Draft →</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </aside>
      </div>
    </Page>
  );
}
