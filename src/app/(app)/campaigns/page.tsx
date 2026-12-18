import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { CampaignChooser } from "@/components/campaigns/chooser";
import { Page } from "@/components/shell/page";
import { Section } from "@/components/ui/section";
import { progressLine, STATUS_LABELS } from "@/server/campaigns/constants";
import { audienceOptions } from "@/server/campaigns/options";
import { listCampaigns } from "@/server/campaigns/store";
import { getDb } from "@/server/db/client";

export const metadata: Metadata = { title: "Campaigns" };
export const dynamic = "force-dynamic";

/** Campaigns: every message different, one click to reach everyone a business driver affects. */
export default async function CampaignsPage() {
  const db = await getDb();
  const [campaigns, options] = await Promise.all([listCampaigns(db), audienceOptions(db)]);
  const live = campaigns.filter((c) => c.campaign.status !== "done");
  const done = campaigns.filter((c) => c.campaign.status === "done");
  return (
    <Page section="Campaigns" meta={`${live.length} running · ${done.length} done`} title="Campaigns">
      <p className="-mt-4 max-w-2xl text-[1.0625rem] text-ink-2">
        Reach everyone a business driver affects. GTMx picks the best person at each account, writes one message at a time as you open it, and keeps every message different. You send each one yourself.
      </p>
      {campaigns.length > 0 && (
        <Section id="yours" title="Your campaigns" aside={`${campaigns.length}`}>
          <ol className="stagger">
            {[...live, ...done].map(({ campaign: c, driverName, progress: p }, i) => (
              <li key={c.id} className="border-b border-rule" style={{ "--i": i } as CSSProperties}>
                <Link href={`/campaigns/${c.id}`} className="row-mark grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 px-3 py-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto]">
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="micro">
                      {STATUS_LABELS[c.status]} · {driverName ?? "Custom audience"}
                    </span>
                    <span className="truncate font-display text-[1.375rem] leading-tight font-semibold tracking-[-0.02em]">{c.name}</span>
                  </span>
                  <span aria-hidden className="flex h-1.5 bg-wash max-md:col-span-2 max-md:row-start-2">
                    <span className="h-full bg-ink" style={{ width: `${p.total ? (p.sent / p.total) * 100 : 0}%` }} />
                    <span className="h-full bg-bar-3" style={{ width: `${p.total ? (p.skipped / p.total) * 100 : 0}%` }} />
                  </span>
                  <span className="text-right text-small font-semibold tabular max-md:col-start-2 max-md:row-start-1">{progressLine(p)}</span>
                </Link>
              </li>
            ))}
          </ol>
        </Section>
      )}
      <CampaignChooser options={options} />
    </Page>
  );
}
