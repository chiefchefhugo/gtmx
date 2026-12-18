import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, json, parseJson, route } from "@/server/http";
import { isSetUp, setPassphrase } from "@/server/auth/owner";
import { createSession } from "@/server/auth/session";
import { passphraseProblem } from "@/server/security/passphrase";
import { tooMany } from "@/server/security/rate-limit";
import { userAgent } from "@/server/auth/request";
import { signinLimit, startSession } from "../_lib";

export const dynamic = "force-dynamic";

/** First run only: set the owner passphrase and sign in. */
export const POST = route(async (req) => {
  const rl = signinLimit(req);
  if (!rl.ok) return tooMany(rl);
  const db = await getDb();
  if (await isSetUp(db)) throw new HttpError(409, "A passphrase is already set. Sign in instead.");
  const { passphrase } = await parseJson(req, z.object({ passphrase: z.string() }));
  const problem = passphraseProblem(passphrase);
  if (problem) throw new HttpError(400, problem);
  await setPassphrase(db, passphrase);
  await startSession(req, await createSession(db, { method: "setup", userAgent: await userAgent() }));
  return json({ ok: true }, { status: 201 });
});
