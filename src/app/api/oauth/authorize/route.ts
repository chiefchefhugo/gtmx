import { getDb } from "@/server/db/client";
import { route } from "@/server/http";
import { requireSession } from "@/server/auth/request";
import { handleAuthorizeDecision } from "@/server/mcp/http";

export const dynamic = "force-dynamic";

/**
 * mcp stream: the consent form's Allow / Deny. Requires the owner's session (and the gate's same-origin check),
 * re-validates the whole request, then redirects to Claude with a code or access_denied.
 */
export const POST = route(async (req: Request) => {
  await requireSession();
  return handleAuthorizeDecision(req, { db: await getDb() });
});
