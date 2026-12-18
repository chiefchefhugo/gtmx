import { preflight, protectedResourceMetadata } from "@/server/mcp/http";

export const dynamic = "force-dynamic";

/** mcp stream: RFC 9728 protected resource metadata for /api/mcp (root form). */
export const GET = (req: Request) => protectedResourceMetadata(req);
export const OPTIONS = () => preflight();
