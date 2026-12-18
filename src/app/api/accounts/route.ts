import { z } from "zod";
import { sql } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import * as S from "@/server/db/schema";
import { HttpError, json, parseJson, parseQuery, qBool, route } from "@/server/http";
import { listAccounts } from "@/server/queries/accounts";
import { nameKey, normalizeCountry, normalizeDomain, sizeBandFor } from "@/server/lib/normalize";

export const dynamic = "force-dynamic";

const Query = z.object({
  q: z.string().max(200).optional(),
  country: z.string().max(2).optional(),
  ownerId: z.uuid().optional(),
  status: z.enum(S.accountStatus.enumValues).optional(),
  starred: qBool.optional(),
  driverId: z.uuid().optional(),
  sort: z.enum(["name", "recent", "driver", "mandate"]).transform((v) => (v === "mandate" ? "driver" : v)).optional(),
  cursor: z.string().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export const GET = route(async (req) => {
  const q = parseQuery(req.url, Query);
  return json(await listAccounts(await getDb(), q));
});

const Create = z.object({
  name: z.string().trim().min(1).max(300),
  website: z.string().trim().max(300).nullish(),
  domain: z.string().trim().max(300).nullish(),
  industry: z.string().trim().max(200).nullish(),
  description: z.string().max(4000).nullish(),
  employeeCount: z.number().int().min(0).nullish(),
  hqCountry: z.string().trim().max(60).nullish(),
  ownerId: z.uuid().nullish(),
  status: z.enum(S.accountStatus.enumValues).optional(),
  starred: z.boolean().optional(),
  tags: z.array(z.string().max(60)).max(50).optional(),
  notes: z.string().max(10000).nullish(),
});

export const POST = route(async (req) => {
  const b = await parseJson(req, Create);
  const db = await getDb();
  const dom = normalizeDomain(b.domain) ?? normalizeDomain(b.website);
  if (dom) {
    const [dup] = await db
      .select({ id: S.accounts.id, name: S.accounts.name })
      .from(S.accounts)
      .where(sql`${S.accounts.domains} @> ARRAY[${dom}]::text[]`)
      .limit(1);
    if (dup) throw new HttpError(409, `An account with domain ${dom} already exists`, { accountId: dup.id, name: dup.name });
  }
  const hq = b.hqCountry ? normalizeCountry(b.hqCountry) : null;
  if (b.hqCountry && !hq) throw new HttpError(400, "Unknown hqCountry");
  const [row] = await db
    .insert(S.accounts)
    .values({
      name: b.name,
      nameKey: nameKey(b.name),
      domains: dom ? [dom] : [],
      website: b.website || (dom ? `https://www.${dom}` : null),
      industry: b.industry ?? null,
      description: b.description ?? null,
      employeeCount: b.employeeCount ?? null,
      sizeBand: sizeBandFor(b.employeeCount ?? null),
      hqCountry: hq,
      ownerId: b.ownerId ?? null,
      status: b.status,
      starred: b.starred,
      tags: b.tags,
      notes: b.notes ?? null,
      source: "manual",
    })
    .returning();
  return json(row, { status: 201 });
});
