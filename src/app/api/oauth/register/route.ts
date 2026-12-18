import { getDb } from "@/server/db/client";
import { route } from "@/server/http";
import { handleRegister, preflight } from "@/server/mcp/http";

export const dynamic = "force-dynamic";

/** mcp stream: OAuth register endpoint for the Claude connector (public clients, no cookies). See src/server/mcp/oauth.ts. */
export const POST = route(async (req: Request) => handleRegister(req, { db: await getDb() }));
export const OPTIONS = () => preflight();
