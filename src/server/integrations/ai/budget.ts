import { and, count, eq, gte, sum } from "drizzle-orm";
import type { Db } from "../../db/create";
import { aiAuditLog } from "../../db/schema";

/** Default monthly cap when GTMX_AI_MONTHLY_BUDGET_USD is unset. */
export const DEFAULT_BUDGET_USD = 20;
/** Essential calls (classification, drafts the user asked for) keep running until spend reaches this multiple of the budget. */
export const HARD_STOP_FACTOR = 1.5;

export type AiUsageSummary = {
  /** "YYYY-MM" (UTC). */
  month: string;
  spendUsd: number;
  /** Real (non-stub) calls that reached the provider this month. */
  calls: number;
  inputTokens: number;
  outputTokens: number;
  budgetUsd: number;
  remainingUsd: number;
  /** Non-essential calls (style learning, research briefs, batch drafts) are refused. */
  overBudget: boolean;
  /** Every model call is refused; classification falls back to the offline rules. */
  hardStop: boolean;
};

export function monthlyBudgetUsd(env: Record<string, string | undefined> = process.env): number {
  const raw = env.GTMX_AI_MONTHLY_BUDGET_USD;
  if (raw === undefined || raw.trim() === "") return DEFAULT_BUDGET_USD;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_BUDGET_USD;
}

function monthStart(now: Date) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** Month-to-date AI spend and budget state, for the Settings page and the guard in getAi. */
export async function getAiUsage(db: Db, opts: { now?: Date; budgetUsd?: number } = {}): Promise<AiUsageSummary> {
  const now = opts.now ?? new Date();
  const budgetUsd = opts.budgetUsd ?? monthlyBudgetUsd();
  const from = monthStart(now);
  const [row] = await db
    .select({
      spend: sum(aiAuditLog.costUsd),
      calls: count(),
      input: sum(aiAuditLog.inputTokens),
      output: sum(aiAuditLog.outputTokens),
    })
    .from(aiAuditLog)
    .where(and(gte(aiAuditLog.at, from), eq(aiAuditLog.stub, false), eq(aiAuditLog.status, "ok")));
  // Failed calls can still have spent tokens (e.g. invalid output after repair); count their cost too.
  const [failed] = await db
    .select({ spend: sum(aiAuditLog.costUsd) })
    .from(aiAuditLog)
    .where(and(gte(aiAuditLog.at, from), eq(aiAuditLog.stub, false), eq(aiAuditLog.status, "error")));
  const spendUsd = Math.round((Number(row?.spend ?? 0) + Number(failed?.spend ?? 0)) * 10_000) / 10_000;
  return {
    month: from.toISOString().slice(0, 7),
    spendUsd,
    calls: Number(row?.calls ?? 0),
    inputTokens: Number(row?.input ?? 0),
    outputTokens: Number(row?.output ?? 0),
    budgetUsd,
    remainingUsd: Math.max(0, Math.round((budgetUsd - spendUsd) * 10_000) / 10_000),
    overBudget: spendUsd >= budgetUsd,
    hardStop: spendUsd >= budgetUsd * HARD_STOP_FACTOR,
  };
}
