import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { RunSheet } from "@/components/campaigns/run-sheet";
import type { SheetDTO } from "@/components/campaigns/types";
import { getCampaign } from "@/server/campaigns/store";
import { getDb } from "@/server/db/client";
import { HttpError, isUuid } from "@/server/http";

type Props = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

const load = cache(async (id: string) => {
  if (!isUuid(id)) return null;
  try {
    return await getCampaign(await getDb(), id);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await load((await params).id);
  return { title: c ? c.campaign.name : "Campaign" };
}

/** The run sheet: queue, letter, results. */
export default async function CampaignPage({ params }: Props) {
  const c = await load((await params).id);
  if (!c) notFound();
  return <RunSheet key={c.campaign.id} initial={JSON.parse(JSON.stringify(c)) as SheetDTO} />;
}
