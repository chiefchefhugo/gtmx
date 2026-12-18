import { describe, expect, it, vi } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { AiOutputError, AiRefusalError, AnthropicProvider, isRetryable, type MessagesCreate } from "./anthropic";
import { estimateCostUsd } from "./pricing";
import type { DraftInput } from "./types";

type Msg = Anthropic.Beta.Messages.BetaMessage;
type Body = Parameters<MessagesCreate>[0];

function reply(json: unknown, o: { model?: string; stop?: string; input?: number; output?: number; cacheRead?: number } = {}): Msg {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: o.model ?? "claude-haiku-5-5",
    content: [
      { type: "thinking", thinking: "", signature: "sig" },
      { type: "text", text: typeof json === "string" ? json : JSON.stringify(json), citations: null },
    ],
    stop_reason: o.stop ?? "end_turn",
    stop_sequence: null,
    usage: { input_tokens: o.input ?? 1000, output_tokens: o.output ?? 100, cache_read_input_tokens: o.cacheRead ?? 0, cache_creation_input_tokens: 0 },
  } as unknown as Msg;
}

const apiError = (status: number) => Anthropic.APIError.generate(status, { type: "error", error: { type: "x", message: "boom" } }, "boom", new Headers());

function provider(responses: (Msg | Error)[]) {
  const calls: Body[] = [];
  const create: MessagesCreate = vi.fn(async (body: Body) => {
    calls.push(structuredClone(body));
    const next = responses.shift();
    if (!next) throw new Error("no more mocked responses");
    if (next instanceof Error) throw next;
    return next;
  });
  const sleeps: number[] = [];
  const p = new AnthropicProvider({ create, sleep: async (ms) => void sleeps.push(ms), now: () => new Date("2026-12-18T09:00:00Z") });
  return { p, calls, sleeps };
}

const okClass = {
  category: "not_now",
  objectionType: "none",
  datesMentioned: [{ date: "2027-01-15", phrase: "January" }],
  peopleMentioned: [{ name: "Aino", role: "", email: "" }],
  summary: "Asks to reconnect in January after the budget round",
  language: "en",
  confidence: 0.92,
};
const classifyInput = { direction: "inbound" as const, subject: "Re: e-invoicing", uniqueBody: "Not now, January please.", previousSummaries: [] };

const draftInput: DraftInput = {
  accountId: "a1",
  contactName: "Aino Example",
  language: "en",
  channel: "email",
  styleCard: "- Short emails\n- Hi [name],",
  facts: [{ id: "f1", claim: "Has 4 subsidiaries in Germany" }],
  memory: [],
  doNotRepeat: ["Germany's mandate starts in 2027 and your four entities there are affected"],
  products: [{ name: "Invoicer", oneLiner: "E-invoicing for groups" }],
};
const okDraft = {
  status: "ok",
  subject: "German entities",
  body: "Hi Aino,\n\nYour four German subsidiaries fall under the 2027 B2B e-invoicing rules.\n\nWorth 20 minutes next week?",
  angleUsed: "mandate deadline",
  factIds: ["f1"],
  pastInteractionsReferenced: [],
  noteForSeller: "",
  missing: [],
};

describe("AnthropicProvider: structured output", () => {
  it("classifies with Haiku, a cached system prompt, a JSON schema and usage/cost", async () => {
    const { p, calls } = provider([reply(okClass, { cacheRead: 800 })]);
    const out = await p.classify(classifyInput);
    expect(out).toMatchObject({ category: "not_now", objectionType: undefined, language: "en", model: "claude-haiku-5-5" });
    expect(out.peopleMentioned[0]).toEqual({ name: "Aino", role: undefined, email: undefined });
    expect(out.usage).toMatchObject({ inputTokens: 1000, outputTokens: 100, cacheReadTokens: 800 });
    expect(out.usage!.costUsd).toBe(estimateCostUsd("claude-haiku-5-5", { inputTokens: 1000, outputTokens: 100, cacheReadTokens: 800, cacheWriteTokens: 0 }));
    const body = calls[0];
    expect(body.model).toBe("claude-haiku-5-5");
    expect(body.output_config?.format?.type).toBe("json_schema");
    expect(body.output_config?.effort).toBe("low");
    expect((body.system as { cache_control?: unknown }[])[0].cache_control).toEqual({ type: "ephemeral" });
    expect("thinking" in body).toBe(false);
    expect("fallbacks" in body).toBe(false); // no server-side fallback for Haiku
  });

  it("repairs invalid JSON once and sums usage over both calls", async () => {
    const { p, calls } = provider([reply("{not json"), reply(okClass)]);
    const out = await p.classify(classifyInput);
    expect(out.category).toBe("not_now");
    expect(calls).toHaveLength(2);
    const repair = calls[1].messages;
    expect(repair).toHaveLength(3);
    expect(repair[1]).toMatchObject({ role: "assistant", content: "{not json" });
    expect(String(repair[2].content)).toMatch(/not valid JSON/);
    expect(out.usage!.inputTokens).toBe(2000);
  });

  it("repairs schema violations, then gives up with AiOutputError after one repair", async () => {
    const bad = { ...okClass, category: "maybe", datesMentioned: [{ date: "January", phrase: "January" }] };
    const { p, calls } = provider([reply(bad), reply(bad)]);
    const err = await p.classify(classifyInput).catch((e) => e);
    expect(err).toBeInstanceOf(AiOutputError);
    expect((err as AiOutputError).usage.inputTokens).toBe(2000);
    expect(String(calls[1].messages[2].content)).toMatch(/category/);
    expect(calls).toHaveLength(2);
  });

  it("treats max_tokens truncation as invalid output", async () => {
    const { p, calls } = provider([reply('{"category":', { stop: "max_tokens" }), reply(okClass)]);
    await p.classify(classifyInput);
    expect(String(calls[1].messages[2].content)).toMatch(/max_tokens/);
  });

  it("throws AiRefusalError on a refusal stop reason", async () => {
    const { p } = provider([reply("", { stop: "refusal" })]);
    await expect(p.classify(classifyInput)).rejects.toBeInstanceOf(AiRefusalError);
  });

  it("forces outbound mail into outbound categories and drops past dates", async () => {
    const { p } = provider([reply({ ...okClass, category: "reply_positive", datesMentioned: [{ date: "2026-01-01", phrase: "last January" }] })]);
    const out = await p.classify({ ...classifyInput, direction: "outbound" });
    expect(out.category).toBe("first_touch");
    expect(out.datesMentioned).toEqual([]);
  });
});

describe("AnthropicProvider: retries", () => {
  it("retries 429 and 5xx with exponential backoff, then succeeds", async () => {
    const { p, calls, sleeps } = provider([apiError(429), apiError(529), reply(okClass)]);
    const out = await p.classify(classifyInput);
    expect(out.category).toBe("not_now");
    expect(calls).toHaveLength(3);
    expect(sleeps).toHaveLength(2);
    expect(sleeps[1]).toBeGreaterThan(sleeps[0]);
  });

  it("does not retry a 400", async () => {
    const { p, calls } = provider([apiError(400), reply(okClass)]);
    await expect(p.classify(classifyInput)).rejects.toBeInstanceOf(Anthropic.APIError);
    expect(calls).toHaveLength(1);
  });

  it("gives up after maxAttempts", async () => {
    const { p, calls } = provider([apiError(500), apiError(500), apiError(500), reply(okClass)]);
    await expect(p.classify(classifyInput)).rejects.toBeInstanceOf(Anthropic.APIError);
    expect(calls).toHaveLength(3);
  });

  it("retries connection errors and timeouts", () => {
    expect(isRetryable(new Anthropic.APIConnectionTimeoutError())).toBe(true);
    expect(isRetryable(apiError(408))).toBe(true);
    expect(isRetryable(apiError(401))).toBe(false);
    expect(isRetryable(new Error("x"))).toBe(false);
  });
});

describe("AnthropicProvider: drafts", () => {
  it("drafts with Opus, caches the system prompt and style card, and enables refusal fallback", async () => {
    const { p, calls } = provider([reply(okDraft, { model: "claude-opus-5-5" })]);
    const out = await p.draft(draftInput);
    expect(out).toMatchObject({ status: "ok", subject: "German entities", factIds: ["f1"], model: "claude-opus-5-5" });
    const body = calls[0];
    expect(body.model).toBe("claude-opus-5-5");
    const sys = body.system as { text: string; cache_control?: unknown }[];
    expect(sys).toHaveLength(2);
    expect(sys.every((s) => s.cache_control)).toBe(true);
    expect(sys[1].text).toContain("Short emails");
    expect(body.fallbacks).toBe("default");
    expect(body.betas).toContain("server-side-fallback-2026-07-01");
    // Volatile per-account data is only in the user message (after the cache breakpoints).
    expect(sys[0].text).not.toContain("Has 4 subsidiaries");
    expect(String(body.messages[0].content)).toContain("f1: Has 4 subsidiaries in Germany");
  });

  it("returns needs_research without a call when there are no facts", async () => {
    const { p, calls } = provider([]);
    const out = await p.draft({ ...draftInput, facts: [] });
    expect(out.status).toBe("needs_research");
    expect(calls).toHaveLength(0);
  });

  it("passes through a model needs_research answer", async () => {
    const { p } = provider([reply({ ...okDraft, status: "needs_research", subject: "", body: "", factIds: [], missing: ["subsidiary countries"] }, { model: "claude-opus-5-5" })]);
    expect(await p.draft(draftInput)).toMatchObject({ status: "needs_research", missing: ["subsidiary countries"] });
  });

  it("repairs a LinkedIn note over 300 characters", async () => {
    const long = { ...okDraft, subject: "", body: "x".repeat(320) };
    const short = { ...okDraft, subject: "", body: "Aino, your four German subsidiaries are in scope for the 2027 e-invoicing rules. Open to connect?" };
    const { p, calls } = provider([reply(long, { model: "claude-opus-5-5" }), reply(short, { model: "claude-opus-5-5" })]);
    const out = await p.draft({ ...draftInput, channel: "linkedin" });
    expect(out.status === "ok" && out.body.length).toBeLessThanOrEqual(300);
    expect(String(calls[1].messages[2].content)).toMatch(/320 characters/);
  });

  it("repairs a draft that repeats a doNotRepeat line, uses a cliché or cites an unknown fact", async () => {
    const bad = { ...okDraft, body: `I hope this email finds you well. ${draftInput.doNotRepeat[0]}.`, factIds: ["f9"] };
    const { p, calls } = provider([reply(bad, { model: "claude-opus-5-5" }), reply(okDraft, { model: "claude-opus-5-5" })]);
    await p.draft(draftInput);
    const msg = String(calls[1].messages[2].content);
    expect(msg).toMatch(/doNotRepeat/);
    expect(msg).toMatch(/cliché/);
    expect(msg).toMatch(/f9/);
  });

  it("requires bullet lines for a call talk track", async () => {
    const prose = { ...okDraft, subject: "", body: "Open with the German subsidiaries and ask about their ERP." };
    const bullets = { ...okDraft, subject: "", body: "- Opener: four German subsidiaries\n- Ask: which ERP?\n- Close: 20 minutes next week" };
    const { p } = provider([reply(prose, { model: "claude-opus-5-5" }), reply(bullets, { model: "claude-opus-5-5" })]);
    const out = await p.draft({ ...draftInput, channel: "call" });
    expect(out.status === "ok" && out.body.startsWith("- ")).toBe(true);
  });
});

describe("draft prompt uses the full DraftInput", () => {
  const full: DraftInput = {
    ...draftInput,
    angle: "driver",
    drivers: [{ name: "Germany e-invoicing", label: "Regulation", date: "2027-01-01", phase: "Issue: turnover above EUR 800,000", countries: ["DE"], countryName: "Germany", entityName: "Example GmbH" }],
    pastInteractions: [{ id: "i1", date: "2026-10-01", channel: "email", direction: "outbound", summary: "Sent Peppol note" }],
    avoidOpenings: ["Your four German subsidiaries fall under the 2027 B2B e-invoicing rules."],
    retryReason: "opening repeats a sent message",
    senderName: "Hugo",
    variation: 2,
    products: [{ name: "Invoicer", oneLiner: "E-invoicing for groups", proofPoints: ["Live in four weeks"] }],
  };

  it("puts every field in the user message and keeps the requested angle id", async () => {
    const fresh = { ...okDraft, body: "Hi Aino,\n\nExample GmbH must issue e-invoices from 1 January 2027.\n\nHugo", pastInteractionsReferenced: ["i1"] };
    const { p, calls } = provider([reply(fresh, { model: "claude-opus-5-5" })]);
    const out = await p.draft(full);
    const user = String(calls[0].messages[0].content);
    for (const needle of ["requested angle: driver", "Germany e-invoicing | Regulation | 2027-01-01", "Example GmbH", "i1 | 2026-10-01", "Openings to avoid", "opening repeats a sent message", "seller first name: Hugo", "variation: 2", "Live in four weeks"]) {
      expect(user).toContain(needle);
    }
    expect(out).toMatchObject({ status: "ok", angleUsed: "driver", pastInteractionsReferenced: ["i1"] });
  });

  it("repairs a draft that reuses an opening to avoid or cites an unknown interaction", async () => {
    const bad = { ...okDraft, pastInteractionsReferenced: ["nope"] };
    const good = { ...okDraft, body: "Hi Aino,\n\nExample GmbH must issue e-invoices from 2027.\n\nHugo" };
    const { p, calls } = provider([reply(bad, { model: "claude-opus-5-5" }), reply(good, { model: "claude-opus-5-5" })]);
    await p.draft(full);
    expect(calls).toHaveLength(2);
    const repair = String(calls[1].messages[2].content);
    expect(repair).toMatch(/Openings to avoid/);
    expect(repair).toMatch(/nope/);
  });
});
