import { createHash } from "node:crypto";
import type { Db } from "../../db/create";
import { aiAuditLog } from "../../db/schema";
import type { AiProvider, ClassifyInput, DraftInput } from "./types";
import { stubAi } from "./stub";

export type * from "./types";
export { findReturnDates } from "./stub";

function provider(): AiProvider {
  const mode = process.env.GTMX_AI_MODE ?? "stub";
  if (mode === "stub") return stubAi;
  throw new Error(`GTMX_AI_MODE=${mode} is not implemented yet. Use "stub".`);
}

/**
 * Every model call goes through here so the audit log (hard rule) is never skipped.
 * Only a hash and sizes are stored, never the content.
 */
export function getAi(db: Db) {
  const p = provider();
  async function audited<I, O>(purpose: string, accountId: string | null | undefined, input: I, run: () => Promise<O & { model?: string }>) {
    const raw = JSON.stringify(input);
    const out = await run();
    await db.insert(aiAuditLog).values({
      purpose,
      model: out.model ?? (p.mode === "stub" ? "stub" : "unknown"),
      accountId: accountId ?? null,
      inputSha256: createHash("sha256").update(raw).digest("hex"),
      inputChars: raw.length,
      outputChars: JSON.stringify(out).length,
      stub: p.mode === "stub",
    });
    return out;
  }
  return {
    mode: p.mode,
    classify: (i: ClassifyInput) => audited("classify", i.accountId, i, () => p.classify(i)),
    draft: (i: DraftInput) => audited("draft", i.accountId, i, () => p.draft(i)),
  };
}
