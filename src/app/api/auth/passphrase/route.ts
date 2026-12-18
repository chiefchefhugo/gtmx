import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, json, parseJson, route } from "@/server/http";
import { checkPassphrase, isSetUp, setPassphrase } from "@/server/auth/owner";
import { requireSession } from "@/server/auth/request";
import { revokeAllSessions } from "@/server/auth/session";
import { passphraseProblem } from "@/server/security/passphrase";
import { tooMany } from "@/server/security/rate-limit";
import { signinLimit } from "../_lib";

export const dynamic = "force-dynamic";

/** Change (or first set) the passphrase. Signs out every other device. */
export const POST = route(async (req) => {
  const session = await requireSession();
  const rl = signinLimit(req);
  if (!rl.ok) return tooMany(rl);
  const b = await parseJson(req, z.object({ current: z.string().max(256).optional(), next: z.string() }));
  const db = await getDb();
  if ((await isSetUp(db)) && !(await checkPassphrase(db, b.current ?? ""))) {
    throw new HttpError(401, "Your current passphrase is not right.");
  }
  const problem = passphraseProblem(b.next);
  if (problem) throw new HttpError(400, problem);
  await setPassphrase(db, b.next);
  await revokeAllSessions(db, session.sessionId);
  return json({ ok: true });
});
