import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { getOwner } from "@/server/auth/owner";
import { publicOrigin } from "@/server/auth/oauth-state";
import { route } from "@/server/http";
import { clientKey, rateLimit } from "@/server/security/rate-limit";
import { startOAuth } from "../../m365/_lib";

export const dynamic = "force-dynamic";

/** "Sign in with Microsoft": only for the Microsoft account the owner connected in Settings. */
export const GET = route(async (req) => {
  const origin = publicOrigin(req);
  if (!rateLimit(`ms-signin:${clientKey(req)}`, 10, 15 * 60_000).ok) {
    return NextResponse.redirect(new URL("/signin?error=rate", origin), 303);
  }
  const owner = await getOwner(await getDb());
  if (!owner?.microsoftUserId) return NextResponse.redirect(new URL("/signin?error=microsoft_not_linked", origin), 303);
  return startOAuth(req, "signin", "/signin");
});
