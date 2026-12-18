/**
 * Drafting pipeline: assemble grounded input -> getAi(db).draft -> quality gate
 * (one retry when the opening repeats a sent one, no fact appears in the first
 * two sentences, or a cliché slips in) -> persist the draft and a new version.
 */
import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";
import { getAi } from "../integrations/ai";
import type { DraftOutput } from "../integrations/ai/types";
import { assembleDraftInput, type Assembled } from "./assemble";
import type { DraftChannel, DraftLanguage } from "./constants";
import { evaluateDraft, failures, passes } from "./gate";

export type GenerateOptions = {
  contactId?: string;
  /** Regenerate an existing draft: adds a version instead of creating a draft. */
  draftId?: string;
  channel?: DraftChannel;
  language?: DraftLanguage;
  angle?: string | null;
  steer?: string | null;
  slots?: string[];
  /** stream: inbound. Follow up this unanswered outbound email (No reply). */
  replyTo?: string | null;
  // stream: campaigns. Campaign drafts: link the draft, gate the opening against the campaign's other
  // drafts as well as sent mail, and shift the variation so neighbours in the queue start differently.
  campaignId?: string | null;
  extraOpenings?: string[];
  variationOffset?: number;
  leadDriverId?: string | null;
  threshold?: number;
  now?: Date;
};

export type DraftRow = typeof S.drafts.$inferSelect;
export type VersionRow = typeof S.draftVersions.$inferSelect;

export type GenerateResult =
  | { status: "ok"; draft: DraftRow; version: VersionRow; versions: VersionRow[]; quality: S.DraftQuality; noteForSeller: string }
  | { status: "needs_research"; missing: string[] };

type Ok = Extract<DraftOutput, { status: "ok" }>;

function sourcesFor(out: Ok, a: Assembled): S.DraftSource[] {
  return [
    ...out.factIds.map((id) => {
      const f = a.facts.find((x) => x.id === id);
      return { kind: f?.kind === "trigger" ? ("trigger" as const) : ("account" as const), id, label: (f?.claim ?? id).slice(0, 120) };
    }),
    ...out.pastInteractionsReferenced.map((id) => {
      const p = a.input.pastInteractions?.find((x) => x.id === id);
      return { kind: "interaction" as const, id, label: p ? `${p.date} · ${p.summary}`.slice(0, 120) : id };
    }),
  ];
}

export async function generateDraft(db: Db, o: GenerateOptions): Promise<GenerateResult> {
  let existing: DraftRow | undefined;
  if (o.draftId) {
    [existing] = await db.select().from(S.drafts).where(eq(S.drafts.id, o.draftId));
    if (!existing) throw new HttpError(404, "Draft not found");
    if (existing.status !== "draft") throw new HttpError(409, "This draft was already sent or discarded");
  }
  const contactId = o.contactId ?? existing?.contactId;
  if (!contactId) throw new HttpError(400, "contactId is required");

  const channel = o.channel ?? (existing?.channel as DraftChannel | undefined) ?? "email";
  const language = o.language ?? (existing?.language === "fi" ? "fi" : existing?.language === "en" ? "en" : undefined);
  const angle = o.angle !== undefined ? o.angle : (existing?.angle ?? null);

  const a = await assembleDraftInput(db, { contactId, channel, language, angle, steer: o.steer, slots: o.slots, now: o.now, replyToInteractionId: o.replyTo, leadDriverId: o.leadDriverId });
  const prior = existing
    ? await db.select().from(S.draftVersions).where(eq(S.draftVersions.draftId, existing.id)).orderBy(desc(S.draftVersions.n))
    : [];
  const variation = prior.length + (o.variationOffset ?? 0);
  const ai = getAi(db);
  const gateOpts = { facts: a.input.facts, recentOpenings: [...(o.extraOpenings ?? []), ...a.recentOpenings], bannedPhrases: a.bannedPhrases, threshold: o.threshold };

  const first = await ai.draft({ ...a.input, variation });
  if (first.status !== "ok") return { status: "needs_research", missing: first.missing };
  let out: Ok = first;
  let quality = evaluateDraft(first.body, gateOpts);
  if (!passes(quality)) {
    const retry = await ai.draft({
      ...a.input,
      variation: variation + 1,
      avoidOpenings: [quality.closestOpening, ...(o.extraOpenings ?? []).slice(0, 10), ...a.recentOpenings.slice(0, 10)].filter((x): x is string => !!x),
      retryReason: quality.reasons.join("; "),
    });
    if (retry.status === "ok") {
      const q2 = evaluateDraft(retry.body, gateOpts);
      if (failures(q2) <= failures(quality)) {
        out = retry;
        quality = q2;
      }
    }
    quality = { ...quality, retried: true };
  }
  const { closestOpening: _omit, ...q } = quality;
  void _omit;
  const sources = sourcesFor(out, a);
  const lang = a.input.language;

  return db.transaction(async (tx) => {
    let draft: DraftRow;
    let n = (prior[0]?.n ?? 0) + 1;
    if (existing) {
      // Keep hand edits: if the current text differs from the latest version, save it as an "edited" version first.
      const latest = prior[0];
      if (latest && (latest.text !== existing.text || (latest.subject ?? "") !== (existing.subject ?? ""))) {
        await tx.insert(S.draftVersions).values({
          draftId: existing.id,
          n,
          kind: "edited",
          channel: existing.channel,
          language: existing.language,
          angle: existing.angle,
          subject: existing.subject,
          text: existing.text,
          sources: existing.sources,
          quality: existing.quality,
          model: "user",
        });
        n++;
      }
      [draft] = await tx
        .update(S.drafts)
        .set({ channel, language: lang, angle: out.angleUsed, subject: out.subject, text: out.body, sources, similarityScore: q.similarity, quality: q, model: out.model, readyAt: null })
        .where(eq(S.drafts.id, existing.id))
        .returning();
    } else {
      [draft] = await tx
        .insert(S.drafts)
        .values({
          accountId: a.account.id,
          contactId: a.contact.id,
          campaignId: o.campaignId ?? null,
          channel,
          language: lang,
          angle: out.angleUsed,
          subject: out.subject,
          text: out.body,
          sources,
          similarityScore: q.similarity,
          quality: q,
          model: out.model,
        })
        .returning();
    }
    const [version] = await tx
      .insert(S.draftVersions)
      .values({
        draftId: draft.id,
        n,
        kind: "generated",
        channel,
        language: lang,
        angle: out.angleUsed,
        steer: o.steer?.trim() || null,
        subject: out.subject,
        text: out.body,
        sources,
        quality: q,
        noteForSeller: out.noteForSeller,
        model: out.model,
      })
      .returning();
    const versions = await tx.select().from(S.draftVersions).where(eq(S.draftVersions.draftId, draft.id)).orderBy(S.draftVersions.n);
    return { status: "ok" as const, draft, version, versions, quality: q, noteForSeller: out.noteForSeller };
  });
}

export type DraftPatch = {
  subject?: string | null;
  text?: string;
  channel?: DraftChannel;
  language?: DraftLanguage;
  angle?: string | null;
  ready?: boolean;
  status?: "draft" | "discarded";
  restoreVersionId?: string;
};

/** Save edits (re-running the gate on the new text), restore a version, mark ready, or discard. */
export async function updateDraft(db: Db, id: string, p: DraftPatch): Promise<DraftRow | null> {
  const [d] = await db.select().from(S.drafts).where(eq(S.drafts.id, id));
  if (!d) return null;
  if (d.status === "sent") throw new HttpError(409, "This draft was already sent");
  const set: Partial<typeof S.drafts.$inferInsert> = {};
  if (p.restoreVersionId) {
    const [v] = await db.select().from(S.draftVersions).where(and(eq(S.draftVersions.id, p.restoreVersionId), eq(S.draftVersions.draftId, id)));
    if (!v) throw new HttpError(404, "Version not found");
    Object.assign(set, { subject: v.subject, text: v.text, channel: v.channel, language: v.language, angle: v.angle, sources: v.sources, quality: v.quality, similarityScore: v.quality?.similarity ?? null });
  }
  if (p.subject !== undefined) set.subject = p.subject;
  if (p.text !== undefined) set.text = p.text;
  if (p.channel) set.channel = p.channel;
  if (p.language) set.language = p.language;
  if (p.angle !== undefined) set.angle = p.angle;
  if (p.ready !== undefined) set.readyAt = p.ready ? new Date() : null;
  if (p.status) set.status = p.status;

  if (p.text !== undefined && p.text !== d.text && d.contactId) {
    const q = await regate(db, d.contactId, p.text).catch(() => null);
    if (q) {
      set.quality = { ...q, retried: false };
      set.similarityScore = q.similarity;
    }
  }
  if (Object.keys(set).length === 0) return d;
  const [row] = await db.update(S.drafts).set(set).where(eq(S.drafts.id, id)).returning();
  return row ?? null;
}

async function regate(db: Db, contactId: string, text: string) {
  const a = await assembleDraftInput(db, { contactId });
  const { closestOpening: _c, ...q } = evaluateDraft(text, { facts: a.input.facts, recentOpenings: a.recentOpenings, bannedPhrases: a.bannedPhrases });
  void _c;
  return q;
}

export async function listVersions(db: Db, draftId: string) {
  return db.select().from(S.draftVersions).where(eq(S.draftVersions.draftId, draftId)).orderBy(S.draftVersions.n);
}

export const draftCount = (db: Db) => db.select({ n: sql<number>`count(*)::int` }).from(S.drafts).where(eq(S.drafts.status, "draft"));
