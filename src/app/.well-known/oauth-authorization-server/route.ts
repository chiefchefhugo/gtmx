import { authorizationServerMetadata, preflight } from "@/server/mcp/http";

export const dynamic = "force-dynamic";

/** mcp stream: RFC 8414 authorization server metadata (GTMx is its own issuer for the connector). */
export const GET = (req: Request) => authorizationServerMetadata(req);
export const OPTIONS = () => preflight();
