import { getDb } from "@/server/db/client";
import { route } from "@/server/http";
import { handleToken, preflight } from "@/server/mcp/http";

export const dynamic = "force-dynamic";

/** mcp stream: OAuth token endpoint for the Claude connector (public clients, no cookies). See src/server/mcp/oauth.ts. */
export const POST = route(async (req: Request) => handleToken(req, { db: await getDb() }));
export const OPTIONS = () => preflight();
