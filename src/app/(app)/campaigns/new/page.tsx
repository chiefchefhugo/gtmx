import type { Metadata } from "next";
import Link from "next/link";
import { AudienceLedger } from "@/components/campaigns/audience-ledger";
import { CampaignChooser } from "@/components/campaigns/chooser";
import { specFromParams } from "@/components/campaigns/spec";
import { Page } from "@/components/shell/page";
import { previewAudience } from "@/server/campaigns/audience";
import type { AudiencePreview } from "@/server/campaigns/constants";
import { audienceOptions } from "@/server/campaigns/options";
import { getDb } from "@/server/db/client";
import { HttpError } from "@/server/http";

export const metadata: Metadata = { title: "New campaign" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** New campaign: the audience ledger for a driver or a filter, or the chooser when none is given. */
export default async function NewCampaignPage({ searchParams }: Props) {
  const spec = specFromParams(await searchParams);
  const db = await getDb();
  let preview: AudiencePreview | null = null;
  let error: string | null = null;
  if (spec) {
    try {
      preview = await previewAudience(db, spec);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      error = e.message;
    }
  }
  if (!preview) {
    return (
      <Page section="Campaigns · New" title="New campaign">
        <Link href="/campaigns" className="micro -mt-4 flex min-h-11 items-center self-start hover:text-ink">
          ← Campaigns
        </Link>
        <CampaignChooser options={await audienceOptions(db)} error={error} />
      </Page>
    );
  }
  return (
    <Page section="Campaigns · Audience" meta={preview.driver ? preview.driver.label : "Custom audience"} title={preview.name}>
      <AudienceLedger preview={JSON.parse(JSON.stringify(preview))} spec={spec!} />
    </Page>
  );
}
