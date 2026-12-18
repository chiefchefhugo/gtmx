import { z } from "zod";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import * as S from "@/server/db/schema";
import { json, parseQuery, route } from "@/server/http";

export const dynamic = "force-dynamic";

const Query = z.object({
  status: z.enum(S.keyDateStatus.enumValues).default("open"),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export const GET = route(async (req) => {
  const q = parseQuery(req.url, Query);
  const rows = await (await getDb())
    .select({ kd: S.keyDates, accountName: S.accounts.name, contactName: S.contacts.fullName })
    .from(S.keyDates)
    .innerJoin(S.accounts, eq(S.accounts.id, S.keyDates.accountId))
    .leftJoin(S.contacts, eq(S.contacts.id, S.keyDates.contactId))
    .where(eq(S.keyDates.status, q.status))
    .orderBy(asc(S.keyDates.date))
    .limit(q.limit);
  return json({ items: rows.map((r) => ({ ...r.kd, accountName: r.accountName, contactName: r.contactName })) });
});
