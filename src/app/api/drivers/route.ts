import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { createDriver, listDrivers, presetStatus } from "@/server/drivers/store";
import { driverStrip } from "@/server/drivers/strip";
import { DriverFields } from "./_schema";

export const dynamic = "force-dynamic";

/** GET: every business driver, the installable presets, and the Accounts strip (accounts per driver by next date). */
export const GET = route(async () => {
  const db = await getDb();
  const [items, presets, strip] = await Promise.all([listDrivers(db), presetStatus(db), driverStrip(db)]);
  return json({ items, presets, strip });
});

export const POST = route(async (req) => json(await createDriver(await getDb(), await parseJson(req, DriverFields)), { status: 201 }));
