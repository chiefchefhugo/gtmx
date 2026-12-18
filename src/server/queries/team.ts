import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";
import { nameKey } from "../lib/normalize";

export const REQUEST_WHAT_MAX = 500;
export const REQUEST_CONTEXT_MAX = 4000;

const newToken = () => randomBytes(24).toString("base64url");

export async function listTeammates(db: Db) {
  return db.select().from(S.teammates).orderBy(desc(S.teammates.isMe), asc(S.teammates.name));
}

export type TeammateWithRequests = typeof S.teammates.$inferSelect & {
  requests: (typeof S.tasks.$inferSelect & { accountName: string | null; contactName: string | null })[];
};

/** Every teammate (me first) with all their open request tasks, soonest due first. Tokens are left out. */
export async function listTeamWithRequests(db: Db): Promise<TeammateWithRequests[]> {
  const [team, reqs] = await Promise.all([
    listTeammates(db),
    db
      .select({ t: S.tasks, accountName: S.accounts.name, contactName: S.contacts.fullName })
      .from(S.tasks)
      .leftJoin(S.accounts, eq(S.accounts.id, S.tasks.accountId))
      .leftJoin(S.contacts, eq(S.contacts.id, S.tasks.contactId))
      .where(and(eq(S.tasks.type, "request"), eq(S.tasks.status, "open")))
      .orderBy(sql`${S.tasks.dueAt} asc nulls last`, asc(S.tasks.createdAt)),
  ]);
  return team.map((m) => ({
    ...m,
    requestLinkToken: null,
    requests: reqs.filter((r) => r.t.fromTeammateId === m.id).map((r) => ({ ...r.t, accountName: r.accountName, contactName: r.contactName })),
  }));
}

export type TeammateInput = {
  name: string;
  email: string;
  role?: string | null;
  isMe?: boolean;
  isKeyPerson?: boolean;
  calendarAccess?: boolean;
};

export async function createTeammate(db: Db, input: TeammateInput) {
  const email = input.email.trim().toLowerCase();
  const [dup] = await db.select({ id: S.teammates.id }).from(S.teammates).where(eq(S.teammates.email, email));
  if (dup) throw new HttpError(409, "A teammate with this email already exists");
  const [row] = await db
    .insert(S.teammates)
    .values({ ...input, email, name: input.name.trim(), requestLinkToken: newToken() })
    .returning();
  return row;
}

export type TeammatePatch = Partial<TeammateInput>;

export async function updateTeammate(db: Db, id: string, patch: TeammatePatch) {
  const set = { ...patch, ...(patch.email ? { email: patch.email.trim().toLowerCase() } : {}) };
  if (Object.keys(set).length === 0) throw new HttpError(400, "Nothing to update");
  if (set.email) {
    const [dup] = await db.select({ id: S.teammates.id }).from(S.teammates).where(eq(S.teammates.email, set.email));
    if (dup && dup.id !== id) throw new HttpError(409, "A teammate with this email already exists");
  }
  const [row] = await db.update(S.teammates).set(set).where(eq(S.teammates.id, id)).returning();
  return row ?? null;
}

export async function rotateRequestToken(db: Db, id: string) {
  const [row] = await db.update(S.teammates).set({ requestLinkToken: newToken() }).where(eq(S.teammates.id, id)).returning();
  return row ?? null;
}

export async function getTeammateByToken(db: Db, token: string) {
  if (!token || token.length < 16 || token.length > 128) return null;
  const [row] = await db.select().from(S.teammates).where(eq(S.teammates.requestLinkToken, token));
  return row ?? null;
}

export type RequestInput = {
  accountName?: string;
  accountId?: string;
  contactName?: string;
  what: string;
  context?: string;
  dueDate?: string | Date | null;
};

export async function submitRequest(db: Db, token: string, input: RequestInput) {
  const tm = await getTeammateByToken(db, token);
  if (!tm) throw new HttpError(404, "Not found");
  const what = input.what?.trim() ?? "";
  if (!what) throw new HttpError(400, "Please describe what you need");
  if (what.length > REQUEST_WHAT_MAX) throw new HttpError(400, `"What" must be at most ${REQUEST_WHAT_MAX} characters`);
  if ((input.context?.length ?? 0) > REQUEST_CONTEXT_MAX) throw new HttpError(400, `Context must be at most ${REQUEST_CONTEXT_MAX} characters`);

  let accountId = input.accountId ?? null;
  const notes: string[] = [];
  const accountName = input.accountName?.trim();
  if (accountId) {
    const [a] = await db.select({ id: S.accounts.id }).from(S.accounts).where(eq(S.accounts.id, accountId));
    if (!a) accountId = null;
  }
  if (!accountId && accountName) {
    const key = nameKey(accountName);
    if (key) {
      const matches = await db.select({ id: S.accounts.id }).from(S.accounts).where(eq(S.accounts.nameKey, key)).limit(2);
      if (matches.length === 1) accountId = matches[0].id;
    }
    if (!accountId) notes.push(`Account: ${accountName}`);
  }
  if (input.contactName?.trim()) notes.push(`Contact: ${input.contactName.trim()}`);
  const context = [...notes, input.context?.trim()].filter(Boolean).join("\n") || null;

  let dueAt: Date | null = null;
  if (input.dueDate) {
    const d = new Date(input.dueDate);
    if (!Number.isNaN(d.getTime())) dueAt = d;
  }

  const [task] = await db
    .insert(S.tasks)
    .values({ type: "request", title: what, context, dueAt, accountId, fromTeammateId: tm.id, source: "request_link" })
    .returning();
  return task;
}
