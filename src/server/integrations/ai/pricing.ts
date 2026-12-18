import type { AiUsage } from "./types";

/** The three models the intelligence layer uses. Exact ids, no date suffixes. */
export const MODELS = {
  classify: "claude-haiku-5-5",
  draft: "claude-opus-5-5",
  style: "claude-sonnet-5-5",
  research: "claude-opus-5-5",
} as const;

/**
 * USD per million tokens, Anthropic first-party list prices (Dec 2026).
 * cacheRead/cacheWrite are per-model where published; Haiku's cache read is an
 * estimate at 0.1x input. Cache writes use the 5-minute TTL rate (1.25x input).
 * This is an estimate for the budget guard, not an invoice.
 */
const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5 },
};
/** Unknown model (e.g. a server-side fallback we don't list): price it like Opus 4.8, the most expensive above. */
const FALLBACK = PRICES["claude-opus-4-8"];

export function estimateCostUsd(model: string, t: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number }): number {
  const p = PRICES[model] ?? FALLBACK;
  const usd = (t.inputTokens * p.input + t.outputTokens * p.output + t.cacheReadTokens * p.cacheRead + t.cacheWriteTokens * p.input * 1.25) / 1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

export function emptyUsage(model: string): AiUsage {
  return { model, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 };
}

export function addUsage(a: AiUsage, b: AiUsage): AiUsage {
  return {
    model: b.model || a.model,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    costUsd: Math.round((a.costUsd + b.costUsd) * 1_000_000) / 1_000_000,
  };
}
