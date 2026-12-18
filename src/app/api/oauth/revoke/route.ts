import { getDb } from "@/server/db/client";
import { route } from "@/server/http";
import { handleRevoke, preflight } from "@/server/mcp/http";

export const dynamic = "force-dynamic";

/** mcp stream: OAuth revoke endpoint for the Claude connector (public clients, no cookies). See src/server/mcp/oauth.ts. */
export const POST = route(async (req: Request) => handleRevoke(req, { db: await getDb() }));
export const OPTIONS = () => preflight();
