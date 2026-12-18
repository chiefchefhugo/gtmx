import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, json, parseJson, route } from "@/server/http";
import { isSetUp, setPassphrase } from "@/server/auth/owner";
import { createSession } from "@/server/auth/session";
import { passphraseProblem } from "@/server/security/passphrase";
import { tooMany } from "@/server/security/rate-limit";
import { userAgent } from "@/server/auth/request";
import { signinLimit, startSession } from "../_lib";
import { isHosted } from "@/server/deploy/env";

export const dynamic = "force-dynamic";

/** First run only: set the owner passphrase and sign in. */
export const POST = route(async (req) => {
  // deploy: on a hosted deploy the passphrase comes from GTMX_OWNER_PASSPHRASE; nobody can claim the workspace here.
  if (isHosted()) throw new HttpError(403, "Setup is turned off on this deploy. The owner passphrase is set from GTMX_OWNER_PASSPHRASE.");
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
