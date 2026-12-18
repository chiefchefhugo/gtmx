import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, error, json, parseQuery, route } from "@/server/http";
import { corsHeaders, requireAddinAccess, withCors } from "@/server/addin/auth";
import { looksLikeEmail, lookupEmail, lookupMany, normaliseEmail } from "@/server/addin/lookup";

export const dynamic = "force-dynamic";

const Q = z.object({ email: z.string().max(254), others: z.string().max(2000).optional() });

export const OPTIONS = (req: Request) => new Response(null, { status: 204, headers: corsHeaders(req) });

/** Read-only dossier for the open email's sender. `others` = comma-separated other recipients. */
export const GET = route(async (req) => {
  try {
    await requireAddinAccess(req);
    const q = parseQuery(req.url, Q);
    const email = normaliseEmail(q.email);
    if (!looksLikeEmail(email)) return withCors(req, error(400, "Not an email address"));
    const others = [...new Set((q.others ?? "").split(",").map(normaliseEmail).filter((e) => e !== email && looksLikeEmail(e)))].slice(0, 20);
    const db = await getDb();
    const result = await lookupEmail(db, email);
    const alsoOn = result.known ? [] : await lookupMany(db, others);
    return withCors(req, json({ ...result, alsoOn }, { headers: { "Cache-Control": "no-store" } }));
  } catch (e) {
    // Errors also carry CORS so the pane can read the 401 and show the pairing form.
    if (e instanceof HttpError) return withCors(req, error(e.status, e.message, e.details));
    throw e;
  }
});
