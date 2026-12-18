import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { parseDrivers } from "@/server/drivers/import";
import { importDrivers } from "@/server/drivers/store";

export const dynamic = "force-dynamic";

const Body = z.object({ text: z.string().min(1).max(500_000), commit: z.boolean().default(false) });

/** commit false = preview what would be created; true = save. */
export const POST = route(async (req) => {
  const b = await parseJson(req, Body);
  const parsed = parseDrivers(b.text);
  if (!b.commit || parsed.drivers.length === 0) return json({ ...parsed, saved: null });
  return json({ ...parsed, saved: await importDrivers(await getDb(), parsed.drivers) });
});
