/**
 * Intelligence CLI (stop `pnpm dev` first: PGlite allows one process).
 *   pnpm tsx scripts/intelligence.ts usage
 *   pnpm tsx scripts/intelligence.ts style
 *   pnpm tsx scripts/intelligence.ts research <accountId> [--apply-locations]
 * Uses GTMX_AI_MODE / ANTHROPIC_API_KEY like the app (stub by default).
 */
import { createDb } from "../src/server/db/create";
import { getAi } from "../src/server/integrations/ai";
import { applyLocationSuggestions, runResearch } from "../src/server/intelligence/research";
import { updateStyleCard } from "../src/server/intelligence/style";

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  const db = await createDb({ migrate: true });
  try {
    if (cmd === "usage") {
      const ai = getAi(db);
      console.log(JSON.stringify({ mode: ai.mode, ...(await ai.usage()) }, null, 2));
    } else if (cmd === "style") {
      const r = await updateStyleCard(db);
      console.log(`Style card (${r.source}, ${r.sampleSize} sent emails, stored: ${r.stored}):\n${r.card}`);
    } else if (cmd === "research" && arg) {
      const r = await runResearch(db, arg);
      console.log(JSON.stringify(r, null, 2));
      if (process.argv.includes("--apply-locations")) console.log(`Locations added: ${await applyLocationSuggestions(db, arg, r.locationSuggestions)}`);
    } else {
      console.log("Usage: tsx scripts/intelligence.ts usage | style | research <accountId> [--apply-locations]");
      process.exitCode = 1;
    }
  } finally {
    await db.$close?.();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
