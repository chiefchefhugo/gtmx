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
import { isApiPath, isPublicPath } from "./routes";
import { readSessionCookie, sessionCookie, validateSession } from "./session";
import { publicTokenLimit } from "./public-limit";

export async function gate(req: NextRequest): Promise<NextResponse> {
  const { pathname, search } = req.nextUrl;
  if (isApiPath(pathname) && !csrfOk(req)) {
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
    console.error("[auth] session check failed", e);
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
