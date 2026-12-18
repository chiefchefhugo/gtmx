/**
 * The access gate, run by src/proxy.ts on every request except build assets.
 *  1. CSRF: mutating requests must come from our own origin.
 *  2. Public paths pass (health, sign-in, public request form, static files).
 *  3. Everything else needs a valid session: API -> 401 JSON, pages -> redirect to /signin.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "../db/client";
import { authEnabled } from "./config";
import { csrfOk } from "./csrf";
import { isApiPath, isBearerApiPath, isPublicPath } from "./routes";
import { readSessionCookie, sessionCookie, validateSession } from "./session";
import { publicTokenLimit } from "./public-limit";
import { hostedConfigProblems, isHosted } from "../deploy/env";
import { logError } from "../http";

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** deploy: a plain page that says what the hosted deploy is missing (no data, no secrets). */
function notConfigured(problems: string[]): NextResponse {
  const items = problems.map((p) => `<li>${esc(p)}</li>`).join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>GTMx · almost there</title><style>body{font:16px/1.55 system-ui,sans-serif;color:#0a0a0a;max-width:36rem;margin:0 auto;padding:calc(3rem + env(safe-area-inset-top)) 1.25rem 3rem}h1{font-size:2rem;letter-spacing:-.02em;margin:0 0 1rem}li{margin:.5rem 0}p{color:#444}</style></head><body><h1>GTMx is deployed. One step left.</h1><ul>${items}</ul><p>Then open Deployments, pick the latest one and choose Redeploy. Step-by-step: docs/DEPLOY.md in the repository.</p></body></html>`;
  return new NextResponse(html, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function gate(req: NextRequest): Promise<NextResponse> {
  const { pathname, search } = req.nextUrl;
  if (isHosted() && pathname !== "/api/health" && !pathname.startsWith("/_next/")) {
    const problems = hostedConfigProblems();
    if (problems.length) return notConfigured(problems);
  }
  // mcp stream: bearer-token endpoints of the Claude connector carry no cookies, so no CSRF origin check.
  if (isApiPath(pathname) && !isBearerApiPath(pathname) && !csrfOk(req)) {
    return NextResponse.json({ error: "Cross-site request blocked" }, { status: 403 });
  }
  const limited = publicTokenLimit(req, pathname);
  if (limited && !limited.ok) {
    return NextResponse.json(
      { error: "Too many requests. Try again later." },
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSec) } },
    );
  }
  if (!authEnabled() || isPublicPath(pathname)) return NextResponse.next();

  let session = null;
  try {
    session = await validateSession(await getDb(), readSessionCookie(req.cookies));
  } catch (e) {
    console.error("[auth] session check failed", logError(e));
  }
  if (!session) {
    if (isApiPath(pathname)) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
    const url = new URL("/signin", req.url);
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  const res = NextResponse.next();
  if (session.refreshedCookie) res.cookies.set(sessionCookie(req, session.refreshedCookie, session.expiresAt));
  return res;
}
