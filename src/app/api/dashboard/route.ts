import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { getDashboard } from "@/server/queries/dashboard";

export const dynamic = "force-dynamic";

export const GET = route(async () => json(await getDashboard(await getDb())));
