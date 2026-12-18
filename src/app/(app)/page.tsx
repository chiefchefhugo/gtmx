import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Calls } from "@/components/dashboard/calls";
import { DayTimeline } from "@/components/dashboard/day-timeline";
import { DueList } from "@/components/dashboard/due-list";
import { PipelineStrip } from "@/components/dashboard/pipeline-strip";
import { NextMoves } from "@/components/dashboard/next-moves";
import { WeekStrip } from "@/components/dashboard/week-strip";
import { Tally } from "@/components/dashboard/tally";
import { Suggestions } from "@/components/dashboard/suggestions";
import { TeamRequests } from "@/components/dashboard/team-requests";
import { NoReplyList } from "@/components/dashboard/no-reply";
import { ReviewTray } from "@/components/dashboard/review-tray";
import { Page } from "@/components/shell/page";
import { Section } from "@/components/ui/section";
import { Tags } from "@/components/ui/owner";
import { CampaignNudge } from "@/components/campaigns/nudge"; // stream: campaigns
import { loadToday } from "./_data/today";
import { authEnabled } from "@/server/auth/config";
import { getDb } from "@/server/db/client";
import { shouldShowWelcome } from "@/server/onboarding/state";

export const metadata: Metadata = { title: "Today" };

/** 01 Today: an agenda. Big red date, one ink panel with the next best move, the day as a timeline. */
export default async function TodayPage() {
  // onboarding stream: the first sign-in lands on the welcome tour, once.
  if (await shouldShowWelcome(await getDb(), authEnabled())) redirect("/welcome");
  const d = await loadToday();
  const teamCount = d.team.reduce((n, t) => n + t.requests.length, 0);
  // stream: inbound. Unmatched senders without a warning stay in the tray API; Today shows what needs a decision.
  const review = d.review.filter((r) => r.accountId || r.suspicious);
  const isCall = (w: string) => /^call\b/i.test(w);
  const toCall = d.due.filter((x) => isCall(x.what));
  const followUps = d.due.filter((x) => !isCall(x.what));
  const late = (xs: typeof d.due) => xs.filter((x) => x.overdue).length;
  const tally = [
    { key: "meetings", value: d.calls.length, label: d.calls.length === 1 ? "Meeting" : "Meetings", href: "#meetings" },
    { key: "calls", value: toCall.length, label: toCall.length === 1 ? "Call to make" : "Calls to make", href: "#due", late: late(toCall) },
    { key: "follow", value: followUps.length, label: followUps.length === 1 ? "Follow-up" : "Follow-ups", href: "#due", late: late(followUps) },
    { key: "noreply", value: d.noReply.length, label: "No reply", href: "#no-reply" },
    { key: "team", value: teamCount, label: teamCount === 1 ? "Team ask" : "Team asks", href: "/team" },
  ];
  return (
    <Page index={1} section="Today">
      <section className="flex flex-wrap items-stretch gap-10">
        <div className="flex min-w-0 flex-[3_1_34rem] flex-col gap-4 sm:flex-row sm:items-end sm:gap-8">
          <span className="font-display text-[6.5rem] leading-[0.78] font-semibold tracking-[-0.06em] text-signal tabular sm:text-[12.5rem]">
            {d.dayNum}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-5 pb-1">
            <h1 className="font-display text-[1.75rem] leading-none font-semibold tracking-[-0.03em] sm:text-[2.5rem]">
              {d.weekday}, <span className="text-ink-3">{d.month}</span>
            </h1>
            <Tally rows={tally} />
          </div>
        </div>

        {d.suggestions.length > 0 ? (
          <NextMoves moves={d.suggestions.slice(0, 3)} />
        ) : (
          d.nextMove && (
            <aside aria-label="Next best move" className="flex min-w-0 flex-[2_1_22rem] flex-col gap-4 bg-ink p-7 text-paper">
              <span className="micro text-signal-on-ink">Next best move</span>
              <span className="font-display text-[1.625rem] leading-[1.15] font-semibold tracking-[-0.02em]">{d.nextMove.headline}</span>
              <Tags text={d.nextMove.why} onInk />
              <div className="mt-auto flex flex-wrap gap-2.5 pt-2">
                <Link
                  href={d.nextMove.href}
                  className="flex h-11 items-center bg-paper px-5 font-semibold text-ink transition-transform duration-(--duration-quick) active:scale-[0.98]"
                >
                  {d.nextMove.cta}
                </Link>
              </div>
            </aside>
          )
        )}
      </section>

      <WeekStrip week={d.weekly} />

      {/* stream: campaigns. A driver 30 days away or less: start or carry on with its campaign. */}
      <CampaignNudge />

      <DayTimeline calls={d.calls.filter((c) => c.isToday)} />

      {d.calls.length > 0 && (
        <Section id="meetings" title="Meetings" aside={d.calls.length}>
          <Calls calls={d.calls} />
        </Section>
      )}

      <div className="flex flex-wrap gap-10">
        <div className="flex min-w-0 flex-[7_1_32rem] flex-col gap-10">
          <Section id="due" title="Follow-ups" aside={d.due.length > 8 ? `8 of ${d.due.length}` : d.due.length}>
            <DueList items={d.due.slice(0, 8)} />
          </Section>

          {d.noReply.length > 0 && (
            <Section id="no-reply" title="No reply" aside={d.noReply.length > 6 ? `6 of ${d.noReply.length}` : d.noReply.length}>
              <NoReplyList items={d.noReply.slice(0, 6)} />
            </Section>
          )}

          {review.length > 0 && (
            <Section id="review" title="Review" aside={review.length}>
              <ReviewTray items={review} />
            </Section>
          )}
        </div>

        <div className="flex min-w-0 flex-[5_1_21rem] flex-col gap-8">
          <Section id="next" title="Worth a message">
            <Suggestions items={d.suggestions.slice(3, 6)} />
          </Section>

          <section aria-labelledby="team" className="flex flex-col gap-3 bg-warm px-6 py-5">
            <div className="flex items-baseline justify-between">
              <h2 id="team" className="micro">
                Team asks
              </h2>
              <Link href="/team" className="text-small font-semibold">
                All {teamCount} →
              </Link>
            </div>
            <TeamRequests team={d.team} />
          </section>

          <Link href="/pipeline" className="group flex flex-col gap-2.5">
            <span className="micro flex justify-between">
              <span>Pipeline</span>
              <span>{d.pipeline.slice(0, 4).reduce((n, s) => n + s.count, 0)} in play</span>
            </span>
            <PipelineStrip stages={d.pipeline} />
          </Link>
        </div>
      </div>
    </Page>
  );
}
