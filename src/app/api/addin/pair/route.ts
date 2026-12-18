import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, error, json, parseJson, route } from "@/server/http";
import { corsHeaders, pairLimit, withCors } from "@/server/addin/auth";
import { redeemPairingCode } from "@/server/addin/tokens";

export const dynamic = "force-dynamic";

const Body = z.object({ code: z.string().min(8).max(32), label: z.string().max(80).optional() });

export const OPTIONS = (req: Request) => new Response(null, { status: 204, headers: corsHeaders(req) });

/** Public by design: the one-time pairing code is the credential. Strictly rate limited. */
export const POST = route(async (req) => {
  try {
    const r = pairLimit(req);
    if (!r.ok) throw new HttpError(429, "Too many attempts. Wait a few minutes and try again.");
    const b = await parseJson(req, Body);
    const out = await redeemPairingCode(await getDb(), b.code, b.label ?? "Outlook");
    if (!out) throw new HttpError(400, "That code is wrong or has expired. Generate a new one in GTMx Settings.");
    return withCors(req, json({ token: out.token, expiresAt: out.expiresAt.toISOString(), scope: "addin:read" }, { headers: { "Cache-Control": "no-store" } }));
  } catch (e) {
    if (e instanceof HttpError) return withCors(req, error(e.status, e.message, e.details));
    throw e;
  }
});
