import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { MANDATES } from "@/server/mandates/data";
import { mandateStrip } from "@/server/queries/mandates";

export const dynamic = "force-dynamic";

/** GET: the maintained mandate table plus the strip (accounts per country by next deadline). */
export const GET = route(async () => json({ mandates: MANDATES, strip: await mandateStrip(await getDb()) }));
