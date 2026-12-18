/**
 * Hosted deploys set the owner passphrase from GTMX_OWNER_PASSPHRASE instead of a first-run screen,
 * so the first stranger to open the link cannot claim the workspace.
 *  - Applied only while no passphrase exists (stored as a scrypt hash; the env value can then be removed).
 *  - GTMX_OWNER_PASSPHRASE_RESET=1 replaces a forgotten passphrase with the env value on the next
 *    deploy and signs every device out. Remove the flag afterwards.
 */
import type { Db } from "../db/create";
import { authSessions } from "../db/schema";
import { checkPassphrase, isSetUp, setPassphrase } from "../auth/owner";
import { passphraseProblem } from "../security/passphrase";

export type OwnerEnvResult = "set" | "reset" | "kept" | "missing" | "invalid";

export async function ensureOwnerFromEnv(db: Db, env: NodeJS.ProcessEnv = process.env): Promise<{ result: OwnerEnvResult; problem?: string }> {
  const pass = env.GTMX_OWNER_PASSPHRASE;
  const setUp = await isSetUp(db);
  if (!pass) return { result: setUp ? "kept" : "missing" };
  const problem = passphraseProblem(pass);
  if (problem) return { result: setUp ? "kept" : "invalid", problem: `GTMX_OWNER_PASSPHRASE: ${problem}` };
  if (!setUp) {
    await setPassphrase(db, pass);
    return { result: "set" };
  }
  if (env.GTMX_OWNER_PASSPHRASE_RESET === "1" && !(await checkPassphrase(db, pass))) {
    await setPassphrase(db, pass);
    await db.delete(authSessions);
    return { result: "reset" };
  }
  return { result: "kept" };
}
