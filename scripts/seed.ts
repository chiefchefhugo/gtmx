import { count, sql } from "drizzle-orm";
import { createDb } from "../src/server/db/create";
import * as S from "../src/server/db/schema";
import { generateSeed } from "./seed-data";
import { ALL_TABLES } from "./reset";
import { ensureDefaultDrivers, installPreset } from "../src/server/drivers/store";
import { DEFAULT_PRESET } from "../src/server/drivers/presets";

async function insertChunks<T>(label: string, rows: T[], fn: (chunk: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += 500) await fn(rows.slice(i, i + 500));
  console.log(`  inserted ${rows.length} ${label}`);
}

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

  const d = generateSeed({ accounts: n, now: new Date() });
  console.log(`Generated in ${Date.now() - t0} ms, inserting...`);

  await insertChunks("teammates", d.teammates, (r) => db.insert(S.teammates).values(r));
  await insertChunks("products", d.products, (r) => db.insert(S.products).values(r));
  await insertChunks("accounts", d.accounts, (r) => db.insert(S.accounts).values(r));
  await insertChunks("account_locations", d.accountLocations, (r) => db.insert(S.accountLocations).values(r));
  await insertChunks("triggers", d.triggers, (r) => db.insert(S.triggers).values(r));
  const preset = await installPreset(db, DEFAULT_PRESET);
  await ensureDefaultDrivers(db);
  console.log(`  installed ${preset.added} business drivers (preset ${DEFAULT_PRESET})`);
  await insertChunks("contacts", d.contacts, (r) => db.insert(S.contacts).values(r));
  await insertChunks("interactions", d.interactions, (r) => db.insert(S.interactions).values(r));
  await insertChunks("interaction_contacts", d.interactionContacts, (r) => db.insert(S.interactionContacts).values(r));
  await insertChunks("account_memory", d.accountMemory, (r) => db.insert(S.accountMemory).values(r));
  await insertChunks("account_facts", d.accountFacts, (r) => db.insert(S.accountFacts).values(r));
  await insertChunks("key_dates", d.keyDates, (r) => db.insert(S.keyDates).values(r));
  await insertChunks("tasks", d.tasks, (r) => db.insert(S.tasks).values(r));
  await insertChunks("opportunities", d.opportunities, (r) => db.insert(S.opportunities).values(r));
  await insertChunks("voice_profiles", d.voiceProfiles, (r) => db.insert(S.voiceProfiles).values(r));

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
