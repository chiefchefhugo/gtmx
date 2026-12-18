import { createHash } from "node:crypto";
import type { Db } from "../../db/create";
import { aiAuditLog } from "../../db/schema";
import type {
  AiProvider,
  AiUsage,
  Classification,
  ClassifyInput,
  DraftInput,
  DraftOutput,
  ResearchBriefInput,
  ResearchBriefOutput,
  StyleCardInput,
  StyleCardOutput,
} from "./types";
import { stubAi } from "./stub";
import { AnthropicProvider } from "./anthropic";
import { getAiUsage, monthlyBudgetUsd } from "./budget";
import { cleanText } from "../../security/inbound";

export type * from "./types";
export { findReturnDates } from "./stub";
export { getAiUsage, monthlyBudgetUsd, type AiUsageSummary } from "./budget";
export { AnthropicProvider, AiOutputError, AiRefusalError } from "./anthropic";

export class AiBudgetError extends Error {
  constructor(message = "Monthly AI budget reached") {
    super(message);
    this.name = "AiBudgetError";
  }
}

const g = globalThis as unknown as { __gtmxAnthropic?: AnthropicProvider; __gtmxAiWarned?: boolean };

/**
 * Off by default. GTMX_AI_MODE=anthropic plus ANTHROPIC_API_KEY turns on the real provider;
 * anything else (or a missing key) is the offline stub.
 */
export function resolveProvider(env: Record<string, string | undefined> = process.env): AiProvider {
  const mode = env.GTMX_AI_MODE ?? "stub";
  if (mode === "stub") return stubAi;
  if (mode === "anthropic") {
    if (!env.ANTHROPIC_API_KEY) {
      if (!g.__gtmxAiWarned) console.warn("GTMX_AI_MODE=anthropic but ANTHROPIC_API_KEY is not set: using the offline stub.");
      g.__gtmxAiWarned = true;
      return stubAi;
    }
    g.__gtmxAnthropic ??= new AnthropicProvider({ apiKey: env.ANTHROPIC_API_KEY });
    return g.__gtmxAnthropic;
  }
  throw new Error(`Unknown GTMX_AI_MODE=${mode}. Use "stub" or "anthropic".`);
}

type Priority = "essential" | "non_essential";
type Status = "ok" | "error" | "refused_budget" | "fallback_stub";

export type GetAiOptions = {
  /** Override the provider (tests). Defaults to the one GTMX_AI_MODE selects. */
  provider?: AiProvider;
  budgetUsd?: number;
  now?: () => Date;
};

/**
 * Every model call goes through here so the audit log (hard rule) is never skipped.
 * Only a hash, sizes, token counts and a cost estimate are stored, never the content.
 * The budget guard runs here too: non-essential calls stop at the monthly budget,
 * everything stops at 1.5x (classification then falls back to the offline rules).
 */
export function getAi(db: Db, opts: GetAiOptions = {}) {
  const p = opts.provider ?? resolveProvider();
  const isStub = p.mode === "stub";
  const now = opts.now ?? (() => new Date());
  const budgetUsd = opts.budgetUsd ?? monthlyBudgetUsd();

  async function log(purpose: string, accountId: string | null | undefined, raw: string, out: unknown, status: Status, usage?: AiUsage, model?: string) {
    await db.insert(aiAuditLog).values({
      purpose,
      model: usage?.model ?? model ?? (isStub ? "stub" : "unknown"),
      accountId: accountId ?? null,
      inputSha256: createHash("sha256").update(raw).digest("hex"),
      inputChars: raw.length,
      outputChars: out === undefined ? 0 : JSON.stringify(out).length,
      stub: isStub || status === "fallback_stub",
      inputTokens: usage?.inputTokens ?? 0,
      outputTokens: usage?.outputTokens ?? 0,
      cacheReadTokens: usage?.cacheReadTokens ?? 0,
      cacheWriteTokens: usage?.cacheWriteTokens ?? 0,
      costUsd: usage?.costUsd ?? 0,
      status,
    });
  }

  /** Returns null when the budget refuses the call (after logging the refusal). */
  async function guard(purpose: string, accountId: string | null | undefined, raw: string, priority: Priority): Promise<boolean> {
    if (isStub) return true;
    const u = await getAiUsage(db, { now: now(), budgetUsd });
    const refused = u.hardStop || (priority === "non_essential" && u.overBudget);
    if (refused) await log(purpose, accountId, raw, undefined, "refused_budget", undefined, "none");
    return !refused;
  }

  async function audited<O extends { model?: string; usage?: AiUsage }>(
    purpose: string,
    accountId: string | null | undefined,
    input: unknown,
    run: () => Promise<O>,
  ): Promise<O> {
    const raw = JSON.stringify(input);
    try {
      const out = await run();
      await log(purpose, accountId, raw, out, "ok", out.usage, out.model);
      return out;
    } catch (err) {
      const usage = (err as { usage?: AiUsage }).usage;
      await log(purpose, accountId, raw, undefined, "error", usage);
      throw err;
    }
  }

  return {
    mode: p.mode,
    budgetUsd,
    usage: () => getAiUsage(db, { now: now(), budgetUsd }),

    /** Essential. Never throws for budget or provider failures: falls back to the offline rules so mail sync keeps working. */
    async classify(input: ClassifyInput): Promise<Classification> {
      // stream: inbound. Defence in depth: invisible characters and encoded blocks never reach a model,
      // even from a caller that skipped the ingest sanitiser.
      const i = { ...input, subject: cleanText(input.subject).text, uniqueBody: cleanText(input.uniqueBody).text };
      const raw = JSON.stringify(i);
      if (!(await guard("classify", i.accountId, raw, "essential"))) {
        const out = await stubAi.classify(i);
        await log("classify", i.accountId, raw, out, "fallback_stub", undefined, "stub");
        return out;
      }
      try {
        return await audited("classify", i.accountId, i, () => p.classify(i));
      } catch (err) {
        if (isStub) throw err;
        console.warn(`AI classify failed (${(err as Error).name}); using offline rules.`);
        const out = await stubAi.classify(i);
        await log("classify", i.accountId, raw, out, "fallback_stub", undefined, "stub");
        return out;
      }
    },

    /** Essential unless input.essential === false. Throws AiBudgetError when refused. */
    async draft(i: DraftInput): Promise<DraftOutput> {
      const priority: Priority = i.essential === false ? "non_essential" : "essential";
      if (!(await guard("draft", i.accountId, JSON.stringify(i), priority))) throw new AiBudgetError();
      return audited("draft", i.accountId, i, () => p.draft(i));
    },

    /** Non-essential. Null when the provider has no model for it or the budget refuses: use the deterministic card. */
    async styleCard(i: StyleCardInput): Promise<StyleCardOutput | null> {
      if (!p.styleCard) return null;
      if (!(await guard("style_card", null, JSON.stringify(i), "non_essential"))) return null;
      const fn = p.styleCard.bind(p);
      return audited("style_card", null, i, () => fn(i));
    },

    /** Non-essential. Null when the provider has no model for it or the budget refuses: use the deterministic brief. */
    async researchBrief(i: ResearchBriefInput): Promise<ResearchBriefOutput | null> {
      if (!p.researchBrief) return null;
      if (!(await guard("research_brief", i.accountId, JSON.stringify(i), "non_essential"))) return null;
      const fn = p.researchBrief.bind(p);
      return audited("research_brief", i.accountId, i, () => fn(i));
    },
  };
}

export type Ai = ReturnType<typeof getAi>;
