import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { listTeamWithRequests } from "@/server/queries/team";

export const dynamic = "force-dynamic";

/** Team page: every teammate with all their open requests. */
export const GET = route(async () => json(await listTeamWithRequests(await getDb())));
