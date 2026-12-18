import { desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";
import { STAGES, type Opportunity, type Stage } from "@/lib/types";
import { recordStageChange } from "./stageHistory";

export type PipelineItem = Opportunity & {
  accountName: string;
  contactName: string | null;
  contactTitle: string | null;
  ownerName: string | null;
};

/** Flat list for the Pipeline board, optionally one stage. Ordered by meeting date, then last change. */
export async function listOpportunities(db: Db, f: { stage?: Stage } = {}): Promise<PipelineItem[]> {
  const rows = await db
    .select({ o: S.opportunities, accountName: S.accounts.name, contactName: S.contacts.fullName, contactTitle: S.contacts.title, ownerName: S.teammates.name })
    .from(S.opportunities)
    .innerJoin(S.accounts, eq(S.accounts.id, S.opportunities.accountId))
    .leftJoin(S.contacts, eq(S.contacts.id, S.opportunities.contactId))
    .leftJoin(S.teammates, eq(S.teammates.id, S.opportunities.ownerId))
    .where(f.stage ? eq(S.opportunities.stage, f.stage) : undefined)
    .orderBy(sql`${S.opportunities.meetingAt} asc nulls last`, desc(S.opportunities.updatedAt));
  return rows.map((r) => ({ ...r.o, accountName: r.accountName, contactName: r.contactName, contactTitle: r.contactTitle, ownerName: r.ownerName }));
}

export async function getPipeline(db: Db): Promise<Record<Stage, PipelineItem[]>> {
  const out = Object.fromEntries(STAGES.map((s) => [s, [] as PipelineItem[]])) as Record<Stage, PipelineItem[]>;
  for (const r of await listOpportunities(db)) out[r.stage].push(r);
  return out;
}

export type OpportunityInput = {
  accountId: string;
  contactId?: string | null;
  ownerId?: string | null;
  stage?: Stage;
  meetingAt?: Date | null;
  productId?: string | null;
  sizeEstimate?: string | null;
  currency?: string | null;
  nextStep?: string | null;
  closedReason?: string | null;
};

function cleanReason(r: string | null | undefined): string | null {
  const s = r?.replace(/\s+/g, " ").trim();
  return s ? s : null;
}

/** Keeps the account status in step with the pipeline. */
async function syncAccountStatus(db: Db, accountId: string, stage: Stage) {
  const [a] = await db.select({ status: S.accounts.status }).from(S.accounts).where(eq(S.accounts.id, accountId));
  if (!a) return;
  if (stage === "won") {
    if (a.status !== "customer") await db.update(S.accounts).set({ status: "customer" }).where(eq(S.accounts.id, accountId));
  } else if (stage !== "lost" && a.status === "prospect") {
    await db.update(S.accounts).set({ status: "engaged" }).where(eq(S.accounts.id, accountId));
  }
}

function checkClosed(stage: Stage | undefined, reason: string | null) {
  if ((stage === "won" || stage === "lost") && !reason) throw new HttpError(400, "closedReason is required when moving to won or lost");
  if (reason && reason.length > 300) throw new HttpError(400, "closedReason must be one line (max 300 characters)");
}

export async function createOpportunity(db: Db, input: OpportunityInput) {
  const stage = input.stage ?? "booked";
  const closedReason = cleanReason(input.closedReason);
  checkClosed(stage, closedReason);
  const [row] = await db
    .insert(S.opportunities)
    .values({ ...input, stage, closedReason: stage === "won" || stage === "lost" ? closedReason : null })
    .returning();
  await syncAccountStatus(db, row.accountId, stage);
  await recordStageChange(db, { opportunityId: row.id, from: null, to: stage, reason: closedReason });
  return row;
}

export type OpportunityPatch = Partial<Omit<OpportunityInput, "accountId">>;

/** `opts.reason` is the history note for a stage change (won/lost use closedReason). */
export async function updateOpportunity(db: Db, id: string, patch: OpportunityPatch, opts: { reason?: string | null } = {}) {
  const [cur] = await db.select().from(S.opportunities).where(eq(S.opportunities.id, id));
  if (!cur) return null;
  const set: Record<string, unknown> = { ...patch };
  if (patch.stage !== undefined || patch.closedReason !== undefined) {
    const stage = patch.stage ?? cur.stage;
    const reason = patch.closedReason !== undefined ? cleanReason(patch.closedReason) : cur.closedReason;
    checkClosed(stage, reason);
    set.closedReason = stage === "won" || stage === "lost" ? reason : null;
  }
  if (Object.keys(set).length === 0) throw new HttpError(400, "Nothing to update");
  const [row] = await db.update(S.opportunities).set(set).where(eq(S.opportunities.id, id)).returning();
  if (patch.stage) await syncAccountStatus(db, row.accountId, patch.stage);
  if (patch.stage && patch.stage !== cur.stage) {
    await recordStageChange(db, { opportunityId: id, from: cur.stage, to: patch.stage, reason: row.closedReason ?? opts.reason });
  }
  return row;
}
