import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, json, parseJson, route } from "@/server/http";
import { checkPassphrase } from "@/server/auth/owner";
import { createSession } from "@/server/auth/session";
import { userAgent } from "@/server/auth/request";
import { tooMany } from "@/server/security/rate-limit";
import { signinLimit, startSession } from "../_lib";

export const dynamic = "force-dynamic";

export const POST = route(async (req) => {
  const rl = signinLimit(req);
  if (!rl.ok) return tooMany(rl);
  const { passphrase } = await parseJson(req, z.object({ passphrase: z.string().max(256) }));
  const db = await getDb();
  if (!(await checkPassphrase(db, passphrase))) throw new HttpError(401, "That passphrase is not right.");
  await startSession(req, await createSession(db, { method: "passphrase", userAgent: await userAgent() }));
  return json({ ok: true });
});
