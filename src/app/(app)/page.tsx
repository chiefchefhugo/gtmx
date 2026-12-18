import type { Metadata } from "next";
import { Calls } from "@/components/dashboard/calls";
import { DueList } from "@/components/dashboard/due-list";
import { PipelineStrip } from "@/components/dashboard/pipeline-strip";
import { Suggestions } from "@/components/dashboard/suggestions";
import { TeamRequests } from "@/components/dashboard/team-requests";
import { Page } from "@/components/shell/page";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Section } from "@/components/ui/section";
import { today } from "@/lib/mock/dashboard";
import Link from "next/link";

export const metadata: Metadata = { title: "Today" };

// TODO(back end): replace fixture with src/server/queries/today.
export default function TodayPage() {
  const d = today;
  return (
    <Page
      eyebrow={d.dateLabel}
      title="Today"
      actions={
        <>
          <label className="hidden h-11 w-72 items-center gap-2.5 border border-line px-3.5 text-ink-3 focus-within:border-ink lg:flex">
            <Icon name="search" size={16} />
            <input placeholder="Search accounts, people, notes" aria-label="Search" className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-3" />
            <kbd className="border border-line px-1.5 text-[11px] font-sans">⌘K</kbd>
          </label>
          <div className="hidden lg:block">
            <ButtonLink href="/drafts/new" variant="primary">
              New draft
            </ButtonLink>
          </div>
        </>
      }
    >
      {/* Summary */}
      <section aria-label="Summary" className="grid grid-cols-3 border-b border-rule pb-5 lg:grid-cols-4 lg:pb-8">
        {d.stats.map((s, i) => (
          <div
            key={s.label}
            className={`flex flex-col gap-1 ${i > 0 ? "border-l border-rule pl-5 lg:pl-6" : ""} ${i === 3 ? "hidden lg:flex" : ""}`}
          >
            <span className={`font-display text-[2.5rem] leading-[1.1] font-semibold tracking-[-0.03em] tabular lg:text-stat ${s.urgent && s.value > 0 ? "text-signal" : ""}`}>
              {s.value}
            </span>
            <span className="text-ink-3">
              <span className="lg:hidden">{s.short}</span>
              <span className="hidden lg:inline">{s.label}</span>
            </span>
          </div>
        ))}
      </section>

      <div className="flex flex-wrap gap-10 lg:gap-12">
        <div className="flex min-w-0 flex-[2_1_32rem] flex-col gap-10">
          <Section id="due" title="Due back" aside={<span className="hidden sm:inline">Promised dates and overdue replies</span>}>
            <DueList items={d.due} />
          </Section>
          <Section id="next" title="Worth a message now" aside={<span className="hidden sm:inline">Why each one, in one line</span>}>
            <Suggestions items={d.suggestions} />
          </Section>
        </div>

        <aside className="flex min-w-0 flex-[1_1_18rem] flex-col gap-10">
          <Section id="team" title="From the team" aside={<Link href="/team" className="hover:text-ink">All</Link>}>
            <TeamRequests team={d.team} />
          </Section>
          <Section id="week" title="Calls this week">
            <Calls calls={d.calls} />
          </Section>
          <Section id="pipe" title="Pipeline" aside={<Link href="/pipeline" className="hover:text-ink">Open</Link>}>
            <PipelineStrip stages={d.pipeline} />
          </Section>
        </aside>
      </div>
    </Page>
  );
}
