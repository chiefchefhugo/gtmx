import { requireSession } from "@/server/auth/request";
import { route } from "@/server/http";
import { startOAuth } from "../_lib";

export const dynamic = "force-dynamic";

/** Starts "Connect Microsoft 365" (signed-in owner only). */
export const GET = route(async (req) => {
  await requireSession();
  return startOAuth(req, "connect", "/settings");
});
