import { and, desc, eq, or, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";

export type SearchHit =
  | { kind: "account"; id: string; title: string; subtitle: string | null }
  | { kind: "contact"; id: string; accountId: string | null; title: string; subtitle: string | null }
  | { kind: "interaction"; id: string; accountId: string | null; title: string; subtitle: string | null; at: string };

/** Quick global search across accounts, people and logged messages. */
export async function search(db: Db, q: string, limit = 8): Promise<SearchHit[]> {
  const term = q.trim().toLowerCase();
  if (term.length < 2) return [];
  const like = `%${term}%`;
  const prefix = `${term}%`;
  const [acc, ppl, msgs] = await Promise.all([
    db
      .select({ id: S.accounts.id, name: S.accounts.name, industry: S.accounts.industry, domain: sql<string | null>`${S.accounts.domains}[1]` })
      .from(S.accounts)
      .where(or(sql`lower(${S.accounts.name}) like ${like}`, sql`${S.accounts.domains}[1] like ${like}`, eq(S.accounts.businessId, q.trim())))
      .orderBy(sql`lower(${S.accounts.name}) like ${prefix} desc`, S.accounts.nameKey)
      .limit(limit),
    db
      .select({ id: S.contacts.id, accountId: S.contacts.accountId, fullName: S.contacts.fullName, title: S.contacts.title, accountName: S.accounts.name })
      .from(S.contacts)
      .leftJoin(S.accounts, eq(S.accounts.id, S.contacts.accountId))
      .where(or(sql`lower(${S.contacts.fullName}) like ${like}`, sql`${S.contacts.email} like ${like}`))
      .orderBy(sql`lower(${S.contacts.fullName}) like ${prefix} desc`, S.contacts.fullName)
      .limit(limit),
    term.length >= 3
      ? db
          .select({ id: S.interactions.id, accountId: S.interactions.accountId, subject: S.interactions.subject, summary: S.interactions.summary, at: S.interactions.occurredAt })
          .from(S.interactions)
          .where(and(or(sql`lower(${S.interactions.subject}) like ${like}`, sql`lower(${S.interactions.summary}) like ${like}`)))
          .orderBy(desc(S.interactions.occurredAt))
          .limit(limit)
      : Promise.resolve([]),
  ]);
  return [
    ...acc.map((a) => ({ kind: "account" as const, id: a.id, title: a.name, subtitle: [a.industry, a.domain].filter(Boolean).join(" · ") || null })),
    ...ppl.map((p) => ({ kind: "contact" as const, id: p.id, accountId: p.accountId, title: p.fullName, subtitle: [p.title, p.accountName].filter(Boolean).join(", ") || null })),
    ...msgs.map((m) => ({ kind: "interaction" as const, id: m.id, accountId: m.accountId, title: m.subject ?? "(no subject)", subtitle: m.summary, at: m.at.toISOString() })),
  ];
}
