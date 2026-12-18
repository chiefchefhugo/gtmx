import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { countAccounts } from "@/server/queries/accounts";
import { databaseUrl, hostedConfigProblems, isHosted } from "@/server/deploy/env";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  // deploy: a hosted deploy that is missing its database or secret says so instead of failing with a 500.
  if (isHosted()) {
    const problems = hostedConfigProblems();
    if (problems.length) return json({ ok: false, problems }, { status: 503 });
  }
  const db = await getDb();
  return json({ ok: true, db: databaseUrl() ? "postgres" : "pglite", accounts: await countAccounts(db) });
});
