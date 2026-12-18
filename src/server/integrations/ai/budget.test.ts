import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDb, type Db } from "../../db/create";
import * as S from "../../db/schema";
import { AiBudgetError, getAi, getAiUsage, resolveProvider } from "./index";
import { monthlyBudgetUsd } from "./budget";
import { stubAi } from "./stub";
import type { AiProvider, AiUsage, DraftInput } from "./types";

let db: Db;
const NOW = new Date("2026-12-18T10:00:00Z");
const usage = (costUsd: number, model = "claude-opus-5-5"): AiUsage => ({ model, inputTokens: 1200, outputTokens: 300, cacheReadTokens: 900, cacheWriteTokens: 0, costUsd });

function fakeProvider(cost = 0.05): AiProvider & { calls: string[] } {
  const calls: string[] = [];
  return {
    mode: "anthropic",
    calls,
    async classify(i) {
      calls.push("classify");
      return { ...(await stubAi.classify(i)), model: "claude-haiku-5-5", usage: usage(cost / 10, "claude-haiku-5-5") };
    },
    async draft() {
      calls.push("draft");
      return { status: "ok", subject: "s", body: "b", angleUsed: "a", factIds: [], pastInteractionsReferenced: [], noteForSeller: "", model: "claude-opus-5-5", usage: usage(cost) };
    },
    async styleCard() {
      calls.push("style");
      return { card: "- card", model: "claude-sonnet-5-5", usage: usage(cost, "claude-sonnet-5-5") };
    },
  };
}

const draftInput: DraftInput = {
  accountId: "",
  contactName: "A B",
  language: "en",
  channel: "email",
  styleCard: "",
  facts: [{ id: "f", claim: "c" }],
  memory: [],
  doNotRepeat: [],
  products: [],
};

beforeAll(async () => {
  db = await createDb({ pgliteDir: "memory" });
  const [a] = await db.insert(S.accounts).values({ name: "Testi Oy", nameKey: "testi" }).returning();
  draftInput.accountId = a.id;
});
beforeEach(async () => {
  await db.delete(S.aiAuditLog);
});

describe("provider selection", () => {
  it("is off by default and needs both mode and key", () => {
    expect(resolveProvider({}).mode).toBe("stub");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(resolveProvider({ GTMX_AI_MODE: "anthropic" }).mode).toBe("stub");
    warn.mockRestore();
    expect(resolveProvider({ GTMX_AI_MODE: "anthropic", ANTHROPIC_API_KEY: "test-key-not-real" }).mode).toBe("anthropic");
    expect(() => resolveProvider({ GTMX_AI_MODE: "openai" })).toThrow();
  });

  it("reads the monthly budget from env with a default", () => {
    expect(monthlyBudgetUsd({})).toBe(20);
    expect(monthlyBudgetUsd({ GTMX_AI_MONTHLY_BUDGET_USD: "7.5" })).toBe(7.5);
    expect(monthlyBudgetUsd({ GTMX_AI_MONTHLY_BUDGET_USD: "abc" })).toBe(20);
  });
});

describe("audit log with token usage", () => {
  it("records model, tokens and cost, never content", async () => {
    const ai = getAi(db, { provider: fakeProvider(0.04), budgetUsd: 10, now: () => NOW });
    await ai.draft({ ...draftInput, steer: "SECRET-CONTENT" });
    const [row] = await db.select().from(S.aiAuditLog);
    expect(row).toMatchObject({ purpose: "draft", model: "claude-opus-5-5", inputTokens: 1200, outputTokens: 300, cacheReadTokens: 900, costUsd: 0.04, status: "ok", stub: false });
    expect(row.inputSha256).toHaveLength(64);
    expect(JSON.stringify(row)).not.toContain("SECRET-CONTENT");
  });

  it("logs failed calls with status error and rethrows", async () => {
    const p = fakeProvider();
    p.draft = async () => {
      throw Object.assign(new Error("bad output"), { usage: usage(0.02) });
    };
    const ai = getAi(db, { provider: p, budgetUsd: 10, now: () => NOW });
    await expect(ai.draft(draftInput)).rejects.toThrow("bad output");
    const [row] = await db.select().from(S.aiAuditLog);
    expect(row).toMatchObject({ status: "error", costUsd: 0.02 });
    expect((await getAiUsage(db, { now: NOW, budgetUsd: 10 })).spendUsd).toBe(0.02);
  });

  it("falls back to offline rules when a real classify call fails", async () => {
    const p = fakeProvider();
    p.classify = async () => {
      throw new Error("network");
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const ai = getAi(db, { provider: p, budgetUsd: 10, now: () => NOW });
    const out = await ai.classify({ direction: "inbound", subject: "x", uniqueBody: "Please unsubscribe me", previousSummaries: [] });
    warn.mockRestore();
    expect(out.category).toBe("unsubscribe");
    const statuses = (await db.select().from(S.aiAuditLog)).map((r) => r.status).sort();
    expect(statuses).toEqual(["error", "fallback_stub"]);
  });
});

describe("budget guard", () => {
  it("summarises month-to-date spend for Settings", async () => {
    const ai = getAi(db, { provider: fakeProvider(0.5), budgetUsd: 10, now: () => NOW });
    await ai.draft(draftInput);
    await ai.draft(draftInput);
    // Last month's spend does not count.
    await db.insert(S.aiAuditLog).values({ at: new Date("2026-11-30T23:00:00Z"), purpose: "draft", model: "claude-opus-5-5", inputSha256: "x".repeat(64), inputChars: 1, costUsd: 99 });
    const u = await getAiUsage(db, { now: NOW, budgetUsd: 10 });
    expect(u).toMatchObject({ month: "2026-12", spendUsd: 1, calls: 2, budgetUsd: 10, remainingUsd: 9, overBudget: false, hardStop: false });
  });

  it("refuses non-essential calls once the budget is spent, keeps essential ones", async () => {
    const p = fakeProvider(1);
    const ai = getAi(db, { provider: p, budgetUsd: 1, now: () => NOW });
    await ai.draft(draftInput); // spend reaches 1.00 = budget
    expect(await ai.styleCard({ emails: [], stats: {} })).toBeNull();
    await expect(ai.draft({ ...draftInput, essential: false })).rejects.toBeInstanceOf(AiBudgetError);
    const essential = await ai.draft(draftInput); // still under the 1.5x hard stop
    expect(essential.status).toBe("ok");
    expect(p.calls).toEqual(["draft", "draft"]);
    const refused = (await db.select().from(S.aiAuditLog)).filter((r) => r.status === "refused_budget");
    expect(refused.map((r) => r.purpose).sort()).toEqual(["draft", "style_card"]);
  });

  it("hard-stops everything at 1.5x budget; classify falls back to the offline rules", async () => {
    const p = fakeProvider(1.5);
    const ai = getAi(db, { provider: p, budgetUsd: 1, now: () => NOW });
    await ai.draft(draftInput);
    await expect(ai.draft(draftInput)).rejects.toBeInstanceOf(AiBudgetError);
    const out = await ai.classify({ direction: "inbound", subject: "Re", uniqueBody: "Sounds good, interested", previousSummaries: [] });
    expect(out.category).toBe("reply_positive");
    expect(p.calls).toEqual(["draft"]);
    expect((await ai.usage()).hardStop).toBe(true);
  });

  it("never applies to the stub", async () => {
    await db.insert(S.aiAuditLog).values({ purpose: "draft", model: "claude-opus-5-5", inputSha256: "x".repeat(64), inputChars: 1, costUsd: 500, at: NOW });
    const ai = getAi(db, { provider: stubAi, budgetUsd: 1, now: () => NOW });
    expect((await ai.draft(draftInput)).status).toBe("ok");
    expect(await ai.styleCard({ emails: [], stats: {} })).toBeNull(); // the stub has no model for it
  });
});
