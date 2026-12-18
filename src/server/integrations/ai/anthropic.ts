import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { addUsage, emptyUsage, estimateCostUsd, MODELS } from "./pricing";
import {
  checkBrief,
  checkDraft,
  CLASSIFY_SYSTEM,
  classifyUser,
  DRAFT_SYSTEM,
  draftUser,
  RESEARCH_SYSTEM,
  researchUser,
  STYLE_SYSTEM,
  styleCardBlock,
  styleUser,
} from "./prompts";
import { classificationSchema, draftSchema, researchBriefSchema, styleCardSchema } from "./schemas";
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

type CreateParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
type BetaMessage = Anthropic.Beta.Messages.BetaMessage;
type SystemBlock = Anthropic.Beta.Messages.BetaTextBlockParam;
type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;

/** The one SDK call this provider makes. Injectable so tests never touch the network. */
export type MessagesCreate = (body: CreateParams, options?: { timeout?: number }) => Promise<BetaMessage>;

export type AnthropicProviderOptions = {
  create?: MessagesCreate;
  apiKey?: string;
  /** Per-request timeout in ms. Default 60 s. */
  timeoutMs?: number;
  /** Attempts per request including the first. Default 3. */
  maxAttempts?: number;
  /** Base backoff in ms (doubles each retry, plus jitter). Default 800. */
  backoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
};

export class AiOutputError extends Error {
  constructor(
    message: string,
    readonly usage: AiUsage,
  ) {
    super(message);
    this.name = "AiOutputError";
  }
}
export class AiRefusalError extends Error {
  constructor(
    message: string,
    readonly usage: AiUsage,
  ) {
    super(message);
    this.name = "AiRefusalError";
  }
}

const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/** 408/409/429/5xx and connection errors (timeouts included) are worth retrying; 4xx are not. */
export function isRetryable(err: unknown): boolean {
  if (err instanceof Anthropic.APIConnectionError) return true;
  if (err instanceof Anthropic.APIError) {
    const s = err.status ?? 0;
    return s === 408 || s === 409 || s === 429 || s >= 500;
  }
  return false;
}

function retryAfterMs(err: unknown): number | null {
  if (!(err instanceof Anthropic.APIError) || !err.headers) return null;
  const h = err.headers instanceof Headers ? err.headers.get("retry-after") : null;
  const s = h ? Number(h) : NaN;
  return Number.isFinite(s) ? Math.min(s * 1000, 30_000) : null;
}

function usageOf(msg: BetaMessage): AiUsage {
  const u = msg.usage;
  const t = {
    inputTokens: u?.input_tokens ?? 0,
    outputTokens: u?.output_tokens ?? 0,
    cacheReadTokens: u?.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u?.cache_creation_input_tokens ?? 0,
  };
  return { model: msg.model, ...t, costUsd: estimateCostUsd(msg.model, t) };
}

function textOf(msg: BetaMessage): string {
  return msg.content
    .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
}

type StructuredCall<T> = {
  model: string;
  system: SystemBlock[];
  user: string;
  schema: z.ZodType<T>;
  /** Extra deterministic checks; any returned problem triggers the single repair round. */
  check?: (value: T) => string[];
  maxTokens: number;
  effort: "low" | "medium" | "high";
  /** Server-side refusal fallback; available on Opus and Sonnet, not Haiku. */
  fallbacks?: boolean;
};

export class AnthropicProvider implements AiProvider {
  readonly mode = "anthropic" as const;
  private readonly create: MessagesCreate;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly backoffMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => Date;

  constructor(opts: AnthropicProviderOptions = {}) {
    this.timeoutMs = opts.timeoutMs ?? 60_000;
    this.maxAttempts = Math.max(1, opts.maxAttempts ?? 3);
    this.backoffMs = opts.backoffMs ?? 800;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = opts.now ?? (() => new Date());
    if (opts.create) {
      this.create = opts.create;
    } else {
      // SDK retries are off: retry policy lives in send() so it is visible and tested in one place.
      const client = new Anthropic({ apiKey: opts.apiKey, maxRetries: 0, timeout: this.timeoutMs });
      this.create = (body, o) => client.beta.messages.create(body, o);
    }
  }

  /** One request with retries and exponential backoff (honours retry-after). */
  private async send(body: CreateParams): Promise<BetaMessage> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < this.maxAttempts; attempt++) {
      try {
        return await this.create(body, { timeout: this.timeoutMs });
      } catch (err) {
        lastErr = err;
        if (!isRetryable(err) || attempt === this.maxAttempts - 1) throw err;
        const backoff = this.backoffMs * 2 ** attempt + Math.floor(Math.random() * this.backoffMs * 0.25);
        await this.sleep(Math.max(retryAfterMs(err) ?? 0, backoff));
      }
    }
    throw lastErr;
  }

  /** Structured JSON call: schema-constrained output, zod validation, one repair round on invalid output. */
  private async structured<T>(c: StructuredCall<T>): Promise<{ value: T; usage: AiUsage }> {
    const format = zodOutputFormat(c.schema as never);
    const base: CreateParams = {
      model: c.model,
      max_tokens: c.maxTokens,
      system: c.system,
      messages: [{ role: "user", content: c.user }],
      output_config: { effort: c.effort, format: { type: "json_schema", schema: format.schema } },
      ...(c.fallbacks ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
    };
    let usage = emptyUsage(c.model);
    let messages: MessageParam[] = base.messages;
    for (let round = 0; round < 2; round++) {
      const msg = await this.send({ ...base, messages });
      usage = addUsage(usage, usageOf(msg));
      if (msg.stop_reason === "refusal") throw new AiRefusalError("The model declined this request", usage);
      const raw = textOf(msg);
      const problems: string[] = [];
      let value: T | undefined;
      if (msg.stop_reason === "max_tokens") problems.push("output was cut off at max_tokens; return a shorter, complete JSON object");
      else {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          problems.push("output is not valid JSON");
        }
        if (!problems.length) {
          const r = c.schema.safeParse(parsed);
          if (!r.success) problems.push(...r.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`));
          else {
            value = r.data;
            problems.push(...(c.check?.(r.data) ?? []));
          }
        }
      }
      if (!problems.length && value !== undefined) return { value, usage };
      if (round === 1) throw new AiOutputError(`Invalid model output after repair: ${problems.join("; ")}`, usage);
      messages = [
        ...base.messages,
        { role: "assistant", content: raw || "(empty)" },
        {
          role: "user",
          content: `Your previous answer failed validation:\n${problems.map((p) => `- ${p}`).join("\n")}\n\nReturn the complete corrected JSON object, following every rule in the system prompt.`,
        },
      ];
    }
    throw new AiOutputError("unreachable", usage);
  }

  async classify(i: ClassifyInput): Promise<Classification> {
    const today = this.now().toISOString().slice(0, 10);
    const { value: v, usage } = await this.structured({
      model: MODELS.classify,
      system: [{ type: "text", text: CLASSIFY_SYSTEM, cache_control: { type: "ephemeral" } }],
      user: classifyUser(i, today),
      schema: classificationSchema,
      maxTokens: 2000,
      effort: "low",
    });
    let category = v.category;
    if (i.direction === "outbound" && !["first_touch", "follow_up", "meeting_logistics", "other"].includes(category)) {
      category = i.previousSummaries.length ? "follow_up" : "first_touch";
    }
    return {
      direction: i.direction,
      category,
      objectionType: v.objectionType === "none" ? undefined : v.objectionType,
      datesMentioned: v.datesMentioned.filter((d) => d.date >= today),
      peopleMentioned: v.peopleMentioned.map((p) => ({ name: p.name, role: p.role || undefined, email: p.email || undefined })),
      summary: v.summary.split(/\s+/).slice(0, 20).join(" "),
      language: v.language,
      confidence: Math.min(1, Math.max(0, v.confidence)),
      model: usage.model,
      usage,
    };
  }

  async draft(i: DraftInput): Promise<DraftOutput> {
    // No facts means no account-specific opener: answer without spending a call.
    if (i.facts.length === 0) return { status: "needs_research", missing: ["No stored facts for this account yet"], model: MODELS.draft };
    const { value: v, usage } = await this.structured({
      model: MODELS.draft,
      system: [
        { type: "text", text: DRAFT_SYSTEM, cache_control: { type: "ephemeral" } },
        { type: "text", text: styleCardBlock(i.styleCard), cache_control: { type: "ephemeral" } },
      ],
      user: draftUser(i),
      schema: draftSchema,
      check: (d) => checkDraft(i, d),
      maxTokens: 8000,
      effort: "medium",
      fallbacks: true,
    });
    if (v.status === "needs_research") return { status: "needs_research", missing: v.missing, model: usage.model, usage };
    return {
      status: "ok",
      subject: i.channel === "email" ? v.subject.trim() : "",
      body: v.body.trim(),
      // A requested angle is a contract with the UI (angle picker, rotation): keep its id.
      angleUsed: i.angle ?? v.angleUsed.trim(),
      factIds: v.factIds,
      pastInteractionsReferenced: v.pastInteractionsReferenced,
      noteForSeller: v.noteForSeller.trim(),
      model: usage.model,
      usage,
    };
  }

  async styleCard(i: StyleCardInput): Promise<StyleCardOutput> {
    const { value, usage } = await this.structured({
      model: MODELS.style,
      system: [{ type: "text", text: STYLE_SYSTEM, cache_control: { type: "ephemeral" } }],
      user: styleUser(i),
      schema: styleCardSchema,
      check: (v) => (v.card.trim() ? [] : ["card is empty"]),
      maxTokens: 4000,
      effort: "low",
      fallbacks: true,
    });
    return { card: value.card.trim(), model: usage.model, usage };
  }

  async researchBrief(i: ResearchBriefInput): Promise<ResearchBriefOutput> {
    const { value: v, usage } = await this.structured({
      model: MODELS.research,
      system: [{ type: "text", text: RESEARCH_SYSTEM, cache_control: { type: "ephemeral" } }],
      user: researchUser(i),
      schema: researchBriefSchema,
      check: (b) => checkBrief(i, b),
      maxTokens: 4000,
      effort: "low",
      fallbacks: true,
    });
    if (v.status === "needs_research") return { status: "needs_research", missing: v.missing, model: usage.model, usage };
    return { status: "ok", text: v.text.trim(), pitchAngle: v.pitchAngle.trim(), factIds: v.factIds, model: usage.model, usage };
  }
}
