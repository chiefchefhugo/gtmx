import type { Metadata } from "next";
import Link from "next/link";
import { Page } from "@/components/shell/page";
import { DriversSettings } from "@/components/drivers/drivers-settings";
import type { DriverDTO } from "@/server/drivers/constants";
import { getDb } from "@/server/db/client";
import { listDrivers, presetStatus } from "@/server/drivers/store";

export const metadata: Metadata = { title: "Business drivers" };
export const dynamic = "force-dynamic";

/** Settings → Business drivers: the events that make accounts likely to buy now. */
export default async function DriversPage() {
  const db = await getDb();
  const [items, presets] = await Promise.all([listDrivers(db), presetStatus(db)]);
  return (
    <Page index={7} section="Settings · Business drivers" meta="What makes an account likely to buy now" title="Drivers">
      <Link href="/settings" className="micro -mt-4 flex min-h-11 items-center self-start hover:text-ink">
        ← Settings
      </Link>
      <DriversSettings initial={JSON.parse(JSON.stringify(items)) as DriverDTO[]} presets={presets} />
    </Page>
  );
}
