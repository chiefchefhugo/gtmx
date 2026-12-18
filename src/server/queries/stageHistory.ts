import { asc, desc, eq } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import type { Stage } from "@/lib/types";

export type StageChange = {
  id: string;
  opportunityId: string;
  fromStage: Stage | null;
  toStage: Stage;
  at: Date;
  reason: string | null;
};

/** Appends one history row. Callers only call this when the stage really changed (or on creation, from = null). */
export async function recordStageChange(
  db: Db,
  c: { opportunityId: string; from: Stage | null; to: Stage; reason?: string | null; at?: Date },
): Promise<void> {
  await db.insert(S.opportunityStageHistory).values({
    opportunityId: c.opportunityId,
    fromStage: c.from,
    toStage: c.to,
    reason: c.reason?.trim() || null,
    at: c.at ?? new Date(),
  });
}

/** History of one opportunity, oldest first. */
export async function getOpportunityHistory(db: Db, opportunityId: string): Promise<StageChange[]> {
  return db
    .select()
    .from(S.opportunityStageHistory)
    .where(eq(S.opportunityStageHistory.opportunityId, opportunityId))
    .orderBy(asc(S.opportunityStageHistory.at), asc(S.opportunityStageHistory.id));
}

export type AccountStageChange = StageChange & { meetingAt: Date | null };

/** Every stage change across an account's opportunities, newest first (dossier and pre-call brief). */
export async function getAccountStageHistory(db: Db, accountId: string, limit = 30): Promise<AccountStageChange[]> {
  const rows = await db
    .select({ h: S.opportunityStageHistory, meetingAt: S.opportunities.meetingAt })
    .from(S.opportunityStageHistory)
    .innerJoin(S.opportunities, eq(S.opportunities.id, S.opportunityStageHistory.opportunityId))
    .where(eq(S.opportunities.accountId, accountId))
    .orderBy(desc(S.opportunityStageHistory.at), desc(S.opportunityStageHistory.id))
    .limit(limit);
  return rows.map((r) => ({ ...r.h, meetingAt: r.meetingAt }));
}
