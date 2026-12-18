import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { getPipeline } from "@/server/queries/pipeline";

export const dynamic = "force-dynamic";

export const GET = route(async () => json(await getPipeline(await getDb())));
