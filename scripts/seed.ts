import { count, sql } from "drizzle-orm";
import { createDb } from "../src/server/db/create";
import * as S from "../src/server/db/schema";
import { ALL_TABLES } from "./reset";
import { insertSeed } from "./seed-core";

async function main() {
  const t0 = Date.now();
  const force = process.argv.includes("--force");
  const n = Number(process.env.SEED_ACCOUNTS ?? 3000);
  const db = await createDb();

  const [{ c }] = await db.select({ c: count() }).from(S.accounts);
  if (c > 0 && !force) {
    console.error(`accounts already has ${c} rows. Re-run with --force to wipe and reseed.`);
    await db.$close?.();
    process.exit(1);
  }
  if (force) {
    await db.execute(sql.raw(`TRUNCATE ${ALL_TABLES.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`));
  }

  await insertSeed(db, n);

  console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await db.$close?.();
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
