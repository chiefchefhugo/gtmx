import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { installPreset, presetStatus, removePreset } from "@/server/drivers/store";

export const dynamic = "force-dynamic";

const Body = z.object({ key: z.string().min(1).max(60), action: z.enum(["install", "remove"]) });

export const GET = route(async () => json({ items: await presetStatus(await getDb()) }));

/** Install (idempotent) or remove every driver of a preset. */
export const POST = route(async (req) => {
  const b = await parseJson(req, Body);
  const db = await getDb();
  const result = b.action === "install" ? await installPreset(db, b.key) : await removePreset(db, b.key);
  return json({ ...result, presets: await presetStatus(db) });
});
