import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { countAccounts } from "@/server/queries/accounts";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const db = await getDb();
  const usePostgres = !!process.env.DATABASE_URL && !process.env.PGLITE_DIR;
  return json({ ok: true, db: usePostgres ? "postgres" : "pglite", accounts: await countAccounts(db) });
});
