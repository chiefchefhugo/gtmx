import { sql } from "drizzle-orm";
import { createDb } from "../src/server/db/create";

export const ALL_TABLES = [
  "ai_audit_log", "import_jobs", "voice_profiles", "opportunities", "tasks", "drafts", "campaigns", "triggers", "drivers", "products",
  "research_briefs", "message_fingerprints", "account_memory", "account_facts", "key_dates", "interaction_contacts",
  "interactions", "contacts", "account_locations", "accounts", "teammates",
];

async function main() {
  const db = await createDb();
  await db.execute(sql.raw(`TRUNCATE ${ALL_TABLES.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`));
  await db.$close?.();
  console.log("Reset done: all tables truncated.");
}

// Only run when executed directly (seed.ts imports ALL_TABLES).
if (process.argv[1] && /reset\.ts$/.test(process.argv[1])) {
  main().then(
    () => process.exit(0),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
