import { getDb } from "@/server/db/client";
import { route } from "@/server/http";
import { handleMcp } from "@/server/mcp/http";

export const dynamic = "force-dynamic";
// Tool calls (briefs, the similarity gate over 200 sent messages) can take a few seconds on a cold start.
export const maxDuration = 30;

/**
 * mcp stream: GTMx's remote MCP server (Streamable HTTP, stateless). Bearer access tokens only, never cookies.
 * See src/server/mcp/http.ts and docs/CONNECTOR.md.
 */
const handler = route(async (req: Request) => handleMcp(req, { db: await getDb() }));
export const POST = handler;
export const GET = handler;
export const DELETE = handler;
export const OPTIONS = handler;
