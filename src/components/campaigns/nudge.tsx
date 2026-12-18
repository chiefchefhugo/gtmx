import Link from "next/link";
import { progressLine } from "@/server/campaigns/constants";
import { campaignNudge } from "@/server/campaigns/options";
import { getDb } from "@/server/db/client";

const away = (d: number) => (d === 0 ? "today" : `${d}d`);

/**
 * Today: one quiet line when a business driver is 30 days away or less. Start a campaign for it,
 * or carry on with the one already running. Renders nothing otherwise.
 */
export async function CampaignNudge() {
  const n = await campaignNudge(await getDb());
  if (!n) return null;
  const d = n.driver;
  const href = n.kind === "start" ? `/campaigns/new?driver=${d.id}` : `/campaigns/${n.campaignId}`;
  return (
    <Link href={href} className="row-mark group flex min-h-11 flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-y border-rule px-3 py-3">
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="micro">Campaign</span>
        <span className="font-semibold">
          {d.name} <span className="font-normal text-ink-3 tabular">· {away(d.daysAway ?? 0)}</span>
        </span>
        <span className="text-small text-ink-3">
          {n.kind === "start" ? `${d.accounts.toLocaleString("en-GB")} ${d.accounts === 1 ? "account" : "accounts"}` : `${n.status === "paused" ? "Paused · " : ""}${progressLine(n.progress)}`}
        </span>
      </span>
      <span className="text-small font-semibold">{n.kind === "start" ? "Reach →" : "Carry on →"}</span>
    </Link>
  );
}
