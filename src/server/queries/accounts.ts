import { and, desc, eq, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { nameKey } from "../lib/normalize";
import { scopeSql } from "../drivers/scope";
import type { AccountDetail, AccountListItem, Page, TimelineItem } from "@/lib/types";

export type AccountFilter = {
  q?: string;
  country?: string; // matches HQ or any location
  /** Accounts a business driver applies to (its countries, industries and size bands). */
  driverId?: string;
  ownerId?: string;
  status?: AccountListItem["status"];
  starred?: boolean;
  /** "driver" sorts by driver exposure (accounts.mandate_score). */
  sort?: "name" | "recent" | "driver";
  cursor?: string | null;
  limit?: number;
};

type Cursor = { v: string | number | null; id: string };
const enc = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString("base64url");
const dec = (s: string): Cursor | null => {
  try {
    return JSON.parse(Buffer.from(s, "base64url").toString());
  } catch {
    return null;
  }
};

/** Keyset-paginated account list, built for virtualised lists of thousands of rows. */
export async function listAccounts(db: Db, f: AccountFilter = {}): Promise<Page<AccountListItem>> {
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 200);
  const sort = f.sort ?? "name";
  const where: SQL[] = [];
  if (f.q) {
    const like = `%${f.q.trim().toLowerCase()}%`;
    where.push(
      or(
        sql`lower(${S.accounts.name}) like ${like}`,
        sql`exists (select 1 from unnest(${S.accounts.domains}) d where d like ${like})`,
        sql`${S.accounts.businessId} = ${f.q.trim()}`,
      )!,
    );
  }
  if (f.country) {
    const c = f.country.toUpperCase();
    where.push(
      or(
        eq(S.accounts.hqCountry, c),
        sql`exists (select 1 from ${S.accountLocations} l where l.account_id = ${S.accounts.id} and l.country = ${c})`,
      )!,
    );
  }
  if (f.driverId) where.push(sql`exists (select 1 from ${S.drivers} where ${S.drivers.id} = ${f.driverId} and ${scopeSql()})`);
  if (f.ownerId) where.push(eq(S.accounts.ownerId, f.ownerId));
  if (f.status) where.push(eq(S.accounts.status, f.status));
  if (f.starred) where.push(eq(S.accounts.starred, true));

  // Sort key + id tiebreak, with a matching keyset predicate.
  const key =
    sort === "recent"
      ? sql`coalesce(${S.accounts.lastTouchAt}, 'epoch'::timestamptz)`
      : sort === "driver"
        ? sql`coalesce(${S.accounts.mandateScore}, -1)`
        : sql`${S.accounts.nameKey}`;
  const descending = sort !== "name";
  const cur = f.cursor ? dec(f.cursor) : null;
  if (cur) {
    const v = sort === "recent" ? sql`${cur.v}::timestamptz` : sort === "driver" ? sql`${cur.v}::real` : sql`${cur.v}`;
    where.push(
      descending
        ? sql`(${key}, ${S.accounts.id}) < (${v}, ${cur.id}::uuid)`
        : sql`(${key}, ${S.accounts.id}) > (${v}, ${cur.id}::uuid)`,
    );
  }

  const rows = await db
    .select({
      id: S.accounts.id,
      name: S.accounts.name,
      industry: S.accounts.industry,
      hqCountry: S.accounts.hqCountry,
      sizeBand: S.accounts.sizeBand,
      status: S.accounts.status,
      starred: S.accounts.starred,
      lastTouchAt: S.accounts.lastTouchAt,
      mandateScore: S.accounts.mandateScore,
      domain: sql<string | null>`${S.accounts.domains}[1]`,
      ownerName: S.teammates.name,
      countries: sql<string[]>`coalesce((select array_agg(distinct l.country order by l.country) from ${S.accountLocations} l where l.account_id = ${S.accounts.id}), '{}')`,
      contactCount: sql<number>`(select count(*)::int from ${S.contacts} c where c.account_id = ${S.accounts.id})`,
      sortKey: sql<string | number>`${key}`,
    })
    .from(S.accounts)
    .leftJoin(S.teammates, eq(S.teammates.id, S.accounts.ownerId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(descending ? sql`${key} desc` : sql`${key} asc`, descending ? desc(S.accounts.id) : S.accounts.id)
    .limit(limit + 1);

  const more = rows.length > limit;
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const items = page.map(({ sortKey: _s, ...r }) => r);
  return {
    items,
    nextCursor: more && last ? enc({ v: toCursorValue(last.sortKey), id: last.id }) : null,
  };
}

function toCursorValue(v: unknown): string | number | null {
  if (v instanceof Date) return v.toISOString();
  return v as string | number | null;
}

export async function countAccounts(db: Db): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(S.accounts);
  return r.n;
}

export async function getAccount(db: Db, id: string): Promise<AccountDetail | null> {
  const [a] = await db.select().from(S.accounts).where(eq(S.accounts.id, id));
  if (!a) return null;
  const [owner, locations, contacts, keyDates, openTasks, opportunities, briefs] = await Promise.all([
    a.ownerId
      ? db.select({ id: S.teammates.id, name: S.teammates.name, email: S.teammates.email }).from(S.teammates).where(eq(S.teammates.id, a.ownerId))
      : Promise.resolve([]),
    db.select().from(S.accountLocations).where(eq(S.accountLocations.accountId, id)).orderBy(S.accountLocations.type, S.accountLocations.country),
    db.select().from(S.contacts).where(eq(S.contacts.accountId, id)).orderBy(S.contacts.status, S.contacts.fullName),
    db.select().from(S.keyDates).where(and(eq(S.keyDates.accountId, id), eq(S.keyDates.status, "open"))).orderBy(S.keyDates.date),
    db.select().from(S.tasks).where(and(eq(S.tasks.accountId, id), eq(S.tasks.status, "open"))).orderBy(S.tasks.dueAt),
    db.select().from(S.opportunities).where(eq(S.opportunities.accountId, id)).orderBy(desc(S.opportunities.updatedAt)),
    db.select().from(S.researchBriefs).where(eq(S.researchBriefs.accountId, id)).orderBy(desc(S.researchBriefs.generatedAt)).limit(1),
  ]);
  return { ...a, owner: owner[0] ?? null, locations, contacts, keyDates, openTasks, opportunities, latestBrief: briefs[0] ?? null };
}

/** Every touch with an account, newest first, with the people involved. */
export async function getTimeline(
  db: Db,
  accountId: string,
  opts: { before?: string; limit?: number } = {},
): Promise<Page<TimelineItem>> {
  const limit = Math.min(opts.limit ?? 30, 100);
  const where = [eq(S.interactions.accountId, accountId)];
  if (opts.before) where.push(lt(S.interactions.occurredAt, new Date(opts.before)));
  const rows = await db
    .select()
    .from(S.interactions)
    .where(and(...where))
    .orderBy(desc(S.interactions.occurredAt))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const ids = page.map((r) => r.id);
  const people = ids.length
    ? await db
        .select({ interactionId: S.interactionContacts.interactionId, id: S.contacts.id, fullName: S.contacts.fullName, email: S.contacts.email })
        .from(S.interactionContacts)
        .innerJoin(S.contacts, eq(S.contacts.id, S.interactionContacts.contactId))
        .where(inArray(S.interactionContacts.interactionId, ids))
    : [];
  const items = page.map((r) => ({
    ...r,
    contacts: people.filter((p) => p.interactionId === r.id).map(({ interactionId: _i, ...p }) => p),
  }));
  return { items, nextCursor: rows.length > limit ? page[page.length - 1].occurredAt.toISOString() : null };
}

export type AccountPatch = Partial<
  Pick<typeof S.accounts.$inferInsert, "name" | "website" | "industry" | "description" | "status" | "ownerId" | "tags" | "notes" | "starred" | "hqCountry" | "sizeBand" | "noReplyDays">
>;

export async function updateAccount(db: Db, id: string, patch: AccountPatch) {
  const set = patch.name ? { ...patch, nameKey: nameKey(patch.name) } : patch;
  const [row] = await db.update(S.accounts).set(set).where(eq(S.accounts.id, id)).returning();
  return row ?? null;
}
