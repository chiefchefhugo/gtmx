import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BriefActions } from "@/components/briefs/actions";
import { briefFilename, briefToMarkdown, briefToText } from "@/components/briefs/format";
import { BackLink, IndexLine } from "@/components/shell/page";
import { PeriodSwitch } from "@/components/briefs/period-switch";
import { BriefSheet } from "@/components/briefs/sheet";
import { getDb } from "@/server/db/client";
import { isUuid } from "@/server/http";
import { getOwnerBrief, resolvePeriod } from "@/server/queries/briefs";
import { getSenderSettings } from "@/server/drafting/sender";

export const metadata: Metadata = { title: "Brief" };

type Props = { params: Promise<{ ownerId: string }>; searchParams: Promise<{ period?: string; from?: string; to?: string }> };

export default async function OwnerBriefPage({ params, searchParams }: Props) {
  const [{ ownerId }, sp] = await Promise.all([params, searchParams]);
  if (!isUuid(ownerId)) notFound();
  const db = await getDb();
  const [brief, sender] = await Promise.all([getOwnerBrief(db, ownerId, resolvePeriod(sp.period, sp.from, sp.to)), getSenderSettings(db)]);
  if (!brief) notFound();
  const by = sender.firstName ?? "GTMx";
  return (
    <main className="mx-auto flex w-full max-w-[85rem] flex-col gap-8 px-5 pt-6 pb-16 sm:px-8 lg:px-10 lg:pt-10 print:p-0">
      <IndexLine index={6} section={`Briefs · ${brief.owner.name}`} />
      <div className="flex flex-col gap-5 print:hidden">
        <BackLink href={`/briefs?period=${brief.period.kind}`}>Briefs</BackLink>
        <PeriodSwitch base={`/briefs/${ownerId}`} kind={brief.period.kind} from={sp.from} to={sp.to} />
        <BriefActions text={briefToText(brief, by)} markdown={briefToMarkdown(brief, by)} filename={briefFilename(brief)} />
      </div>
      <BriefSheet brief={brief} preparedBy={by} />
    </main>
  );
}
