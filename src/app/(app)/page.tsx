import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Calls } from "@/components/dashboard/calls";
import { DayTimeline } from "@/components/dashboard/day-timeline";
import { DueList } from "@/components/dashboard/due-list";
import { PipelineStrip } from "@/components/dashboard/pipeline-strip";
import { NextMoves } from "@/components/dashboard/next-moves";
import { WeekStrip } from "@/components/dashboard/week-strip";
import { Suggestions } from "@/components/dashboard/suggestions";
import { TeamRequests } from "@/components/dashboard/team-requests";
import { NoReplyList } from "@/components/dashboard/no-reply";
import { ReviewTray } from "@/components/dashboard/review-tray";
import { Page } from "@/components/shell/page";
import { Section } from "@/components/ui/section";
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
  return (
    <Page index={1} section="Today">
      <section className="flex flex-wrap items-stretch gap-10">
        <div className="flex min-w-0 flex-[3_1_34rem] flex-col gap-4 sm:flex-row sm:items-end sm:gap-8">
          <span className="font-display text-[6.5rem] leading-[0.78] font-semibold tracking-[-0.06em] text-signal tabular sm:text-[12.5rem]">
            {d.dayNum}
          </span>
          <div className="flex max-w-md flex-col gap-3.5 pb-1">
            <span className="font-display text-[1.75rem] sm:text-[2.5rem] leading-none font-semibold tracking-[-0.03em]">
              {d.weekday},
              <br />
              {d.month}
            </span>
            <h1 className="text-[1.0625rem] leading-normal text-ink-2">{d.greeting}</h1>
          </div>
        </div>

        {d.suggestions.length > 0 ? (
          <NextMoves moves={d.suggestions.slice(0, 3)} />
        ) : (
          d.nextMove && (
            <aside aria-label="Next best move" className="flex min-w-0 flex-[2_1_22rem] flex-col gap-4 bg-ink p-7 text-paper">
              <span className="micro text-signal-on-ink">Next best move</span>
              <span className="font-display text-[1.625rem] leading-[1.15] font-semibold tracking-[-0.02em]">{d.nextMove.headline}</span>
              <span className="text-[#bdbdbd]">{d.nextMove.why}</span>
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
        <Section id="meetings" title="Meetings" aside="Brief before you dial">
          <Calls calls={d.calls} />
        </Section>
      )}

      <div className="flex flex-wrap gap-10">
        <div className="flex min-w-0 flex-[7_1_32rem] flex-col gap-10">
          <Section id="due" title="Due back" aside={<span className="hidden sm:inline">Dates you promised, replies you owe</span>}>
            <DueList items={d.due.slice(0, 8)} />
          </Section>

          {d.noReply.length > 0 && (
            <Section id="no-reply" title="No reply" aside={<span>{d.noReply.length} waiting<span className="hidden sm:inline"> · drafted when you open it</span></span>}>
              <NoReplyList items={d.noReply.slice(0, 6)} />
            </Section>
          )}

          {review.length > 0 && (
            <Section id="review" title="Review" aside="Not acted on by itself">
              <ReviewTray items={review} />
            </Section>
          )}
        </div>

        <div className="flex min-w-0 flex-[5_1_21rem] flex-col gap-8">
          <Section id="next" title="Worth a message" aside="Picked for you">
            <Suggestions items={d.suggestions.slice(3, 6)} />
          </Section>

          <section aria-labelledby="team" className="flex flex-col gap-3 bg-warm px-6 py-5">
            <div className="flex items-baseline justify-between">
              <h2 id="team" className="micro">
                From the team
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
