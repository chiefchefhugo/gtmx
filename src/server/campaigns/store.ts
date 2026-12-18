/**
 * Campaigns: create from an audience, read the run sheet, act on one row at a time.
 * The cost rule lives here: a draft is generated only when its row is opened (or rewritten),
 * one at a time, through the normal drafting pipeline and quality gate.
 */
import { and, asc, desc, eq, gte, inArray, isNotNull, ne, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";
import { generateDraft } from "../drafting/pipeline";
import { markSent } from "../drafting/sent";
import { opening } from "../drafting/gate";
import { previewAudience } from "./audience";
import { isOverridable, type AudienceSpec, type CampaignStatus, type ItemState, type Progress } from "./constants";
import { progressOf, transition, type QueueEvent } from "./queue";
import { aggregateResults, type Results } from "./results";
import { checkVariety } from "./variety";

export type CampaignRow = typeof S.campaigns.$inferSelect;
export type ItemRow = typeof S.campaignItems.$inferSelect;

export type CreateInput = {
  spec: AudienceSpec;
  name?: string | null;
  angle?: string | null;
  steer?: string | null;
  /** accountId -> true (include an overridable excluded row) or false (leave an included row out). */
  overrides?: Record<string, boolean>;
};

export async function createCampaign(db: Db, input: CreateInput, now = new Date()) {
  const preview = await previewAudience(db, input.spec, now);
  const overrides = input.overrides ?? {};
  const rows = preview.rows.map((r) => {
    const o = overrides[r.accountId];
    let exclusion = r.exclusion;
    if (o === true && exclusion?.overridable && r.contactId) exclusion = null;
    else if (o === false && !exclusion) exclusion = { code: "manual", note: "Left out by you when the campaign was created.", overridable: true };
    return { ...r, exclusion, overridden: o === true && !!r.exclusion && !exclusion };
  });
  const ordered = [...rows.filter((r) => !r.exclusion), ...rows.filter((r) => r.exclusion)];
  if (!ordered.some((r) => !r.exclusion)) throw new HttpError(422, "Nobody in this audience can be written to right now.");
  const audience: S.AudienceFilter = input.spec.filter ? { ...input.spec.filter } : {};
  return db.transaction(async (tx) => {
    const [campaign] = await tx
      .insert(S.campaigns)
      .values({
        name: (input.name?.trim() || preview.name).slice(0, 120),
        driverId: preview.driver?.id ?? null,
        angle: input.angle && input.angle !== "auto" ? input.angle : null,
        steer: input.steer?.trim() || null,
        audience,
        status: "active",
      })
      .returning();
    const values = ordered.map((r, i) => ({
      campaignId: campaign.id,
      accountId: r.accountId,
      contactId: r.contactId,
      position: i + 1,
      country: r.country,
      whyNow: r.whyNow,
      contactReason: r.overridden ? [r.contactReason, "included by you"].filter(Boolean).join(" · ") : r.contactReason,
      score: r.score,
      exclusion: r.exclusion?.code ?? null,
      exclusionNote: r.exclusion?.note ?? null,
      included: !r.exclusion,
    }));
    for (let i = 0; i < values.length; i += 200) await tx.insert(S.campaignItems).values(values.slice(i, i + 200));
    return campaign;
  });
}

/** Run sheet row as the client needs it. */
export type RunItem = {
  id: string;
  position: number;
  state: ItemState;
  included: boolean;
  accountId: string;
  accountName: string;
  contactId: string | null;
  contactName: string | null;
  contactTitle: string | null;
  contactEmail: string | null;
  contactReason: string | null;
  country: string | null;
  whyNow: string;
  exclusion: string | null;
  exclusionNote: string | null;
  draftId: string | null;
  subject: string | null;
  variety: S.CampaignVariety | null;
  sentAt: Date | null;
};

async function loadItems(db: Db, campaignId: string, itemId?: string): Promise<RunItem[]> {
  return db
    .select({
      id: S.campaignItems.id,
      position: S.campaignItems.position,
      state: S.campaignItems.state,
      included: S.campaignItems.included,
      accountId: S.campaignItems.accountId,
      accountName: S.accounts.name,
      contactId: S.campaignItems.contactId,
      contactName: S.contacts.fullName,
      contactTitle: S.contacts.title,
      contactEmail: S.contacts.email,
      contactReason: S.campaignItems.contactReason,
      country: S.campaignItems.country,
      whyNow: S.campaignItems.whyNow,
      exclusion: S.campaignItems.exclusion,
      exclusionNote: S.campaignItems.exclusionNote,
      draftId: S.campaignItems.draftId,
      subject: S.drafts.subject,
      variety: S.campaignItems.variety,
      sentAt: S.campaignItems.sentAt,
    })
    .from(S.campaignItems)
    .innerJoin(S.accounts, eq(S.accounts.id, S.campaignItems.accountId))
    .leftJoin(S.contacts, eq(S.contacts.id, S.campaignItems.contactId))
    .leftJoin(S.drafts, eq(S.drafts.id, S.campaignItems.draftId))
    .where(itemId ? and(eq(S.campaignItems.campaignId, campaignId), eq(S.campaignItems.id, itemId)) : eq(S.campaignItems.campaignId, campaignId))
    .orderBy(asc(S.campaignItems.position));
}

/** One run sheet row, fresh from the database (after an action). */
export async function getRunItem(db: Db, campaignId: string, itemId: string): Promise<RunItem> {
  const [row] = await loadItems(db, campaignId, itemId);
  if (!row) throw new HttpError(404, "Row not found in this campaign");
  return row;
}

/** Progress header numbers without the full run sheet. */
export async function getProgress(db: Db, campaignId: string): Promise<Progress> {
  const [rows, results] = await Promise.all([
    db.select({ id: S.campaignItems.id, position: S.campaignItems.position, state: S.campaignItems.state, included: S.campaignItems.included }).from(S.campaignItems).where(eq(S.campaignItems.campaignId, campaignId)),
    campaignResults(db, campaignId),
  ]);
  return progressOf(rows, results.replied, results.meetings);
}

async function loadCampaign(db: Db, id: string): Promise<CampaignRow> {
  const [c] = await db.select().from(S.campaigns).where(eq(S.campaigns.id, id));
  if (!c) throw new HttpError(404, "Campaign not found");
  return c;
}

async function driverOf(db: Db, id: string | null) {
  if (!id) return null;
  const [d] = await db.select({ id: S.drivers.id, name: S.drivers.name, date: S.drivers.date, countries: S.drivers.countries }).from(S.drivers).where(eq(S.drivers.id, id));
  return d ?? null;
}

export async function getCampaign(db: Db, id: string) {
  const campaign = await loadCampaign(db, id);
  const [items, driver, results] = await Promise.all([loadItems(db, id), driverOf(db, campaign.driverId), campaignResults(db, id)]);
  const progress: Progress = progressOf(items, results.replied, results.meetings);
  return { campaign, driver, items, progress, results };
}

export type CampaignSummary = { campaign: CampaignRow; driverName: string | null; progress: Progress };

export async function listCampaigns(db: Db): Promise<CampaignSummary[]> {
  const campaigns = await db.select().from(S.campaigns).orderBy(desc(S.campaigns.updatedAt));
  if (!campaigns.length) return [];
  const ids = campaigns.map((c) => c.id);
  const [counts, names] = await Promise.all([
    db
      .select({
        campaignId: S.campaignItems.campaignId,
        total: sql<number>`(count(*) filter (where ${S.campaignItems.included}))::int`,
        sent: sql<number>`(count(*) filter (where ${S.campaignItems.included} and ${S.campaignItems.state} = 'sent'))::int`,
        skipped: sql<number>`(count(*) filter (where ${S.campaignItems.included} and ${S.campaignItems.state} = 'skipped'))::int`,
        drafted: sql<number>`(count(*) filter (where ${S.campaignItems.included} and ${S.campaignItems.state} = 'drafted'))::int`,
      })
      .from(S.campaignItems)
      .where(inArray(S.campaignItems.campaignId, ids))
      .groupBy(S.campaignItems.campaignId),
    db.select({ id: S.drivers.id, name: S.drivers.name }).from(S.drivers).where(inArray(S.drivers.id, campaigns.map((c) => c.driverId).filter((x): x is string => !!x).concat(["00000000-0000-0000-0000-000000000000"]))),
  ]);
  const replies = await Promise.all(campaigns.map((c) => campaignResults(db, c.id)));
  const byId = new Map(counts.map((r) => [r.campaignId, r]));
  const nameOf = new Map(names.map((n) => [n.id, n.name]));
  return campaigns.map((c, i) => {
    const n = byId.get(c.id);
    const total = n?.total ?? 0;
    return {
      campaign: c,
      driverName: c.driverId ? (nameOf.get(c.driverId) ?? null) : null,
      progress: { total, sent: n?.sent ?? 0, skipped: n?.skipped ?? 0, drafted: n?.drafted ?? 0, queued: total - (n?.sent ?? 0) - (n?.skipped ?? 0) - (n?.drafted ?? 0), replies: replies[i].replied, meetings: replies[i].meetings },
    };
  });
}

/** The live campaign for a driver, if any (for the Accounts strip, Settings and Today). */
export async function campaignsByDriver(db: Db): Promise<Map<string, { id: string; status: CampaignStatus }>> {
  const rows = await db
    .select({ id: S.campaigns.id, driverId: S.campaigns.driverId, status: S.campaigns.status })
    .from(S.campaigns)
    .where(and(isNotNull(S.campaigns.driverId), ne(S.campaigns.status, "done")))
    .orderBy(desc(S.campaigns.createdAt));
  const m = new Map<string, { id: string; status: CampaignStatus }>();
  for (const r of rows) if (!m.has(r.driverId!)) m.set(r.driverId!, { id: r.id, status: r.status });
  return m;
}

export async function updateCampaign(db: Db, id: string, p: { status?: "active" | "paused" | "done"; name?: string; angle?: string | null; steer?: string | null }) {
  await loadCampaign(db, id);
  const set: Partial<typeof S.campaigns.$inferInsert> = {};
  if (p.status) set.status = p.status;
  if (p.name !== undefined && p.name.trim()) set.name = p.name.trim().slice(0, 120);
  if (p.angle !== undefined) set.angle = p.angle && p.angle !== "auto" ? p.angle : null;
  if (p.steer !== undefined) set.steer = p.steer?.trim() || null;
  if (!Object.keys(set).length) return loadCampaign(db, id);
  const [row] = await db.update(S.campaigns).set(set).where(eq(S.campaigns.id, id)).returning();
  return row;
}

async function loadItem(db: Db, campaignId: string, itemId: string) {
  const [item] = await db.select().from(S.campaignItems).where(and(eq(S.campaignItems.id, itemId), eq(S.campaignItems.campaignId, campaignId)));
  if (!item) throw new HttpError(404, "Row not found in this campaign");
  return item;
}

/** One draft in flight per row, so a double open never writes twice. */
const inFlight = new Map<string, Promise<OpenResult>>();

export type OpenResult =
  | { status: "ok"; item: ItemRow; draft: typeof S.drafts.$inferSelect | null; generated: boolean; noteForSeller: string | null }
  | { status: "needs_research"; item: ItemRow; missing: string[] };

/** Open, rewrite, skip or bring back one row. Only open (first time) and rewrite write a draft. */
export async function actOnItem(db: Db, campaignId: string, itemId: string, event: Exclude<QueueEvent, "sent">, now = new Date()): Promise<OpenResult> {
  const key = `${itemId}:${event}`;
  const running = inFlight.get(key);
  if (running) return running;
  const p = act(db, campaignId, itemId, event, now).finally(() => inFlight.delete(key));
  inFlight.set(key, p);
  return p;
}

async function act(db: Db, campaignId: string, itemId: string, event: Exclude<QueueEvent, "sent">, now: Date): Promise<OpenResult> {
  const campaign = await loadCampaign(db, campaignId);
  const item = await loadItem(db, campaignId, itemId);
  let [draft] = item.draftId ? await db.select().from(S.drafts).where(eq(S.drafts.id, item.draftId)) : [];
  const usable = !!draft && draft.status !== "discarded";
  const t = transition(item.state, event, { campaign: campaign.status, hasDraft: event === "restore" ? !!draft : usable, included: item.included });
  if (!t.ok) throw new HttpError(t.status, t.error);

  if (event === "skip" || event === "restore") {
    if (draft && draft.status !== "sent") {
      [draft] = await db.update(S.drafts).set({ status: event === "skip" ? "discarded" : "draft" }).where(eq(S.drafts.id, draft.id)).returning();
    }
    const [row] = await db.update(S.campaignItems).set({ state: t.state }).where(eq(S.campaignItems.id, item.id)).returning();
    return { status: "ok", item: row, draft: draft ?? null, generated: false, noteForSeller: null };
  }

  if (!t.generate) {
    const [row] = item.openedAt ? [item] : await db.update(S.campaignItems).set({ openedAt: now }).where(eq(S.campaignItems.id, item.id)).returning();
    return { status: "ok", item: row, draft: draft ?? null, generated: false, noteForSeller: null };
  }
  if (!item.contactId) throw new HttpError(409, "No person to write to at this account.");

  // The rest of the campaign, for the variety guard: every other draft, and the ones written just before.
  const peers = await db
    .select({ id: S.campaignItems.id, position: S.campaignItems.position, openedAt: S.campaignItems.openedAt, text: S.drafts.text, finalText: S.drafts.finalText })
    .from(S.campaignItems)
    .innerJoin(S.drafts, eq(S.drafts.id, S.campaignItems.draftId))
    .where(and(eq(S.campaignItems.campaignId, campaignId), ne(S.campaignItems.id, item.id), ne(S.drafts.status, "discarded")));
  const peerTexts = peers.map((p) => ({ position: p.position, text: p.finalText ?? p.text }));
  const previous = [...peers].filter((p) => p.openedAt).sort((a, b) => b.openedAt!.getTime() - a.openedAt!.getTime()).map((p) => p.finalText ?? p.text);
  const extraOpenings = peerTexts.map((p) => opening(p.text)).filter(Boolean);
  const base = {
    channel: "email" as const,
    angle: campaign.angle,
    steer: campaign.steer,
    campaignId,
    extraOpenings,
    leadDriverId: campaign.driverId,
    now,
  };
  const offset = item.position - 1;
  let out = await generateDraft(db, usable && event === "rewrite" ? { ...base, draftId: draft!.id, variationOffset: offset } : { ...base, contactId: item.contactId, variationOffset: offset });
  if (out.status !== "ok") return { status: "needs_research", item, missing: out.missing };
  let variety = checkVariety(out.draft.text, peerTexts, previous);
  let rewrites = 0;
  if (!variety.ok) {
    // One more attempt, further along the variation, before showing the warning on the letter.
    const again = await generateDraft(db, { ...base, draftId: out.draft.id, variationOffset: offset + 2 });
    rewrites = 1;
    if (again.status === "ok") {
      const v2 = checkVariety(again.draft.text, peerTexts, previous);
      out = again;
      variety = v2;
    }
  }
  const [row] = await db
    .update(S.campaignItems)
    .set({ state: "drafted", draftId: out.draft.id, openedAt: item.openedAt ?? now, variety: { ...variety, rewrites } })
    .where(eq(S.campaignItems.id, item.id))
    .returning();
  return { status: "ok", item: row, draft: out.draft, generated: true, noteForSeller: out.noteForSeller };
}

/**
 * Bring a left-out row into the queue (when its rule allows it), or leave a row out by hand.
 * Rows that already have a draft or were sent stay where they are.
 */
export async function setItemIncluded(db: Db, campaignId: string, itemId: string, included: boolean) {
  const campaign = await loadCampaign(db, campaignId);
  if (campaign.status === "done") throw new HttpError(409, "This campaign is done. Resume it to change the queue.");
  const item = await loadItem(db, campaignId, itemId);
  if (item.included === included) return item;
  if (included) {
    if (!isOverridable(item.exclusion)) throw new HttpError(409, "This rule cannot be overridden.");
    if (!item.contactId) throw new HttpError(409, "No person to write to at this account.");
    const [row] = await db
      .update(S.campaignItems)
      .set({ included: true, contactReason: [item.contactReason, "included by you"].filter(Boolean).join(" · ") })
      .where(eq(S.campaignItems.id, item.id))
      .returning();
    return row;
  }
  if (item.state === "sent") throw new HttpError(409, "Already sent.");
  const [row] = await db
    .update(S.campaignItems)
    .set({ included: false, exclusion: item.exclusion ?? "manual", exclusionNote: item.exclusionNote ?? "Left out by you." })
    .where(eq(S.campaignItems.id, item.id))
    .returning();
  return row;
}

export async function markItemSent(db: Db, campaignId: string, itemId: string, o: { subject?: string | null; text?: string; followUp?: { date: string; reason?: string } | null }, now = new Date()) {
  const campaign = await loadCampaign(db, campaignId);
  const item = await loadItem(db, campaignId, itemId);
  const [draft] = item.draftId ? await db.select().from(S.drafts).where(eq(S.drafts.id, item.draftId)) : [];
  const t = transition(item.state, "sent", { campaign: campaign.status, hasDraft: !!draft && draft.status === "draft", included: item.included });
  if (!t.ok) throw new HttpError(t.status, t.error);
  const reason = o.followUp ? { ...o.followUp, reason: o.followUp.reason ?? `Follow up on “${campaign.name}”` } : null;
  const sent = await markSent(db, draft!.id, { subject: o.subject, text: o.text, followUp: reason, now });
  const [row] = await db.update(S.campaignItems).set({ state: "sent", sentAt: now }).where(eq(S.campaignItems.id, item.id)).returning();
  await db.update(S.campaigns).set({ updatedAt: now }).where(eq(S.campaigns.id, campaignId));
  return { item: row, draft: sent.draft, interactionId: sent.interaction.id, keyDate: sent.keyDate };
}

export async function campaignResults(db: Db, campaignId: string): Promise<Results> {
  const items = await db
    .select({ accountId: S.campaignItems.accountId, contactId: S.campaignItems.contactId, country: S.campaignItems.country, state: S.campaignItems.state, included: S.campaignItems.included, sentAt: S.campaignItems.sentAt })
    .from(S.campaignItems)
    .where(eq(S.campaignItems.campaignId, campaignId));
  const sent = items.filter((i) => i.sentAt);
  if (!sent.length) return aggregateResults(items, [], []);
  const accountIds = [...new Set(sent.map((i) => i.accountId))];
  const from = new Date(Math.min(...sent.map((i) => i.sentAt!.getTime())));
  const [replies, meetings, opps] = await Promise.all([
    db
      .select({ accountId: S.interactions.accountId, at: S.interactions.occurredAt, category: S.interactions.category })
      .from(S.interactions)
      .where(and(inArray(S.interactions.accountId, accountIds), eq(S.interactions.direction, "inbound"), gte(S.interactions.occurredAt, from))),
    db
      .select({ accountId: S.interactions.accountId, at: S.interactions.occurredAt })
      .from(S.interactions)
      .where(and(inArray(S.interactions.accountId, accountIds), eq(S.interactions.channel, "meeting"), gte(S.interactions.occurredAt, from))),
    db
      .select({ accountId: S.opportunities.accountId, at: S.opportunities.createdAt })
      .from(S.opportunities)
      .where(and(inArray(S.opportunities.accountId, accountIds), gte(S.opportunities.createdAt, from))),
  ]);
  return aggregateResults(
    items,
    replies.map((r) => ({ accountId: r.accountId!, at: r.at, category: r.category })),
    [...meetings.map((m) => ({ accountId: m.accountId!, at: m.at, kind: "meeting" as const })), ...opps.map((o) => ({ accountId: o.accountId, at: o.at, kind: "opportunity" as const }))],
  );
}
