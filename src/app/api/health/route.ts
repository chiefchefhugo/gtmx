import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { countAccounts } from "@/server/queries/accounts";
import { databaseUrl, hostedConfigProblems, isHosted } from "@/server/deploy/env";
import { authEnabled } from "@/server/auth/config";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  // deploy: a hosted deploy that is missing its database or secret says so instead of failing with a 500.
  if (isHosted()) {
    const problems = hostedConfigProblems();
    if (problems.length) return json({ ok: false, problems }, { status: 503 });
  }
  const db = await getDb();
  // review: public endpoint; the account count is shown only when sign-in is off (local development).
  return json({ ok: true, db: databaseUrl() ? "postgres" : "pglite", ...(authEnabled() ? {} : { accounts: await countAccounts(db) }) });
});
