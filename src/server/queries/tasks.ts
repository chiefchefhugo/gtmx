import { and, asc, eq, lte, type SQL } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";

export type TaskFilter = {
  status?: (typeof S.tasks.$inferSelect)["status"];
  type?: (typeof S.tasks.$inferSelect)["type"];
  accountId?: string;
  fromTeammateId?: string;
  dueBefore?: Date;
  limit?: number;
};

export async function listTasks(db: Db, f: TaskFilter = {}) {
  const where: SQL[] = [];
  if (f.status) where.push(eq(S.tasks.status, f.status));
  if (f.type) where.push(eq(S.tasks.type, f.type));
  if (f.accountId) where.push(eq(S.tasks.accountId, f.accountId));
  if (f.fromTeammateId) where.push(eq(S.tasks.fromTeammateId, f.fromTeammateId));
  if (f.dueBefore) where.push(lte(S.tasks.dueAt, f.dueBefore));
  const limit = Math.min(Math.max(f.limit ?? 100, 1), 500);
  return db
    .select({
      task: S.tasks,
      accountName: S.accounts.name,
      contactName: S.contacts.fullName,
      fromTeammateName: S.teammates.name,
    })
    .from(S.tasks)
    .leftJoin(S.accounts, eq(S.accounts.id, S.tasks.accountId))
    .leftJoin(S.contacts, eq(S.contacts.id, S.tasks.contactId))
    .leftJoin(S.teammates, eq(S.teammates.id, S.tasks.fromTeammateId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(asc(S.tasks.dueAt), asc(S.tasks.createdAt))
    .limit(limit)
    .then((rows) => rows.map((r) => ({ ...r.task, accountName: r.accountName, contactName: r.contactName, fromTeammateName: r.fromTeammateName })));
}

export type TaskInput = {
  type: (typeof S.tasks.$inferInsert)["type"];
  title: string;
  context?: string | null;
  dueAt?: Date | null;
  accountId?: string | null;
  contactId?: string | null;
  fromTeammateId?: string | null;
  source?: (typeof S.tasks.$inferInsert)["source"];
};

export async function createTask(db: Db, input: TaskInput) {
  const [row] = await db
    .insert(S.tasks)
    .values({ ...input, title: input.title.trim() })
    .returning();
  return row;
}

export type TaskPatch = Partial<
  Pick<TaskInput, "type" | "title" | "context" | "dueAt" | "accountId" | "contactId"> & {
    status: (typeof S.tasks.$inferSelect)["status"];
    snoozedUntil: Date | null;
  }
>;

/** Status rules: done stamps completedAt, snoozed needs snoozedUntil, reopening clears both. */
export async function updateTask(db: Db, id: string, patch: TaskPatch) {
  const set: Record<string, unknown> = { ...patch };
  if (patch.status === "done") {
    set.completedAt = new Date();
    set.snoozedUntil = null;
  } else if (patch.status === "snoozed") {
    if (!patch.snoozedUntil) throw new HttpError(400, "snoozedUntil is required when snoozing a task");
    set.completedAt = null;
  } else if (patch.status === "open") {
    set.completedAt = null;
    set.snoozedUntil = null;
  }
  if (Object.keys(set).length === 0) throw new HttpError(400, "Nothing to update");
  const [row] = await db.update(S.tasks).set(set).where(eq(S.tasks.id, id)).returning();
  return row ?? null;
}
