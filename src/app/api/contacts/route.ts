import { z } from "zod";
import { and, asc, eq, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import * as S from "@/server/db/schema";
import { HttpError, json, parseJson, parseQuery, route } from "@/server/http";
import { normalizeEmail, seniorityFromTitle, splitName } from "@/server/lib/normalize";

export const dynamic = "force-dynamic";

const Query = z.object({
  accountId: z.uuid().optional(),
  q: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const GET = route(async (req) => {
  const q = parseQuery(req.url, Query);
  const where: SQL[] = [];
  if (q.accountId) where.push(eq(S.contacts.accountId, q.accountId));
  if (q.q) {
    const like = `%${q.q.trim().toLowerCase()}%`;
    where.push(or(sql`lower(${S.contacts.fullName}) like ${like}`, sql`${S.contacts.email} like ${like}`)!);
  }
  const rows = await (await getDb())
    .select({ c: S.contacts, accountName: S.accounts.name })
    .from(S.contacts)
    .leftJoin(S.accounts, eq(S.accounts.id, S.contacts.accountId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(asc(S.contacts.fullName))
    .limit(q.limit);
  return json({ items: rows.map((r) => ({ ...r.c, accountName: r.accountName })) });
});

const Create = z.object({
  fullName: z.string().trim().min(1).max(200),
  accountId: z.uuid().nullish(),
  title: z.string().trim().max(200).nullish(),
  email: z.string().trim().max(320).nullish(),
  phone: z.string().trim().max(60).nullish(),
  linkedinUrl: z.string().trim().max(500).nullish(),
  language: z.enum(S.language.enumValues).nullish(),
  doNotContact: z.boolean().optional(),
});

export const POST = route(async (req) => {
  const b = await parseJson(req, Create);
  const db = await getDb();
  let email: string | null = null;
  if (b.email) {
    email = normalizeEmail(b.email);
    if (!email) throw new HttpError(400, "Invalid email");
    const [dup] = await db.select({ id: S.contacts.id }).from(S.contacts).where(eq(S.contacts.email, email));
    if (dup) throw new HttpError(409, "A contact with this email already exists", { contactId: dup.id });
  }
  if (b.accountId) {
    const [a] = await db.select({ id: S.accounts.id }).from(S.accounts).where(eq(S.accounts.id, b.accountId));
    if (!a) throw new HttpError(400, "Unknown accountId");
  }
  const [row] = await db
    .insert(S.contacts)
    .values({
      ...splitName(b.fullName),
      fullName: b.fullName,
      accountId: b.accountId ?? null,
      title: b.title ?? null,
      seniority: seniorityFromTitle(b.title),
      email,
      phone: b.phone ?? null,
      linkedinUrl: b.linkedinUrl ?? null,
      language: b.language ?? null,
      doNotContact: b.doNotContact,
      source: "manual",
    })
    .returning();
  return json(row, { status: 201 });
});
