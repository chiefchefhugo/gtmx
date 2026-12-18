import type { Db } from "../src/server/db/create";
import * as S from "../src/server/db/schema";
import { generateSeed } from "./seed-data";
import { ensureDefaultDrivers, installPreset } from "../src/server/drivers/store";
import { DEFAULT_PRESET } from "../src/server/drivers/presets";

/** Inserts the invented demo data set (no real companies or people). Shared by seed.ts and deploy-prepare.ts. */
export async function insertSeed(db: Db, accounts: number, log: (m: string) => void = console.log): Promise<void> {
  const t0 = Date.now();
  const d = generateSeed({ accounts, now: new Date() });
  log(`Generated in ${Date.now() - t0} ms, inserting...`);
  async function chunks<T>(label: string, rows: T[], fn: (chunk: T[]) => Promise<unknown>) {
    for (let i = 0; i < rows.length; i += 500) await fn(rows.slice(i, i + 500));
    log(`  inserted ${rows.length} ${label}`);
  }
  await chunks("teammates", d.teammates, (r) => db.insert(S.teammates).values(r));
  await chunks("products", d.products, (r) => db.insert(S.products).values(r));
  await chunks("accounts", d.accounts, (r) => db.insert(S.accounts).values(r));
  await chunks("account_locations", d.accountLocations, (r) => db.insert(S.accountLocations).values(r));
  await chunks("triggers", d.triggers, (r) => db.insert(S.triggers).values(r));
  const preset = await installPreset(db, DEFAULT_PRESET);
  await ensureDefaultDrivers(db);
  log(`  installed ${preset.added} business drivers (preset ${DEFAULT_PRESET})`);
  await chunks("contacts", d.contacts, (r) => db.insert(S.contacts).values(r));
  await chunks("interactions", d.interactions, (r) => db.insert(S.interactions).values(r));
  await chunks("interaction_contacts", d.interactionContacts, (r) => db.insert(S.interactionContacts).values(r));
  await chunks("account_memory", d.accountMemory, (r) => db.insert(S.accountMemory).values(r));
  await chunks("account_facts", d.accountFacts, (r) => db.insert(S.accountFacts).values(r));
  await chunks("key_dates", d.keyDates, (r) => db.insert(S.keyDates).values(r));
  await chunks("tasks", d.tasks, (r) => db.insert(S.tasks).values(r));
  await chunks("opportunities", d.opportunities, (r) => db.insert(S.opportunities).values(r));
  await chunks("voice_profiles", d.voiceProfiles, (r) => db.insert(S.voiceProfiles).values(r));
}
