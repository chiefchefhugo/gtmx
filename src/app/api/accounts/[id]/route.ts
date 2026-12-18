import { z } from "zod";
import { getDb } from "@/server/db/client";
import * as S from "@/server/db/schema";
import { HttpError, json, parseJson, requireUuid, route, type IdCtx } from "@/server/http";
import { getAccount, updateAccount } from "@/server/queries/accounts";
import { normalizeCountry } from "@/server/lib/normalize";

export const dynamic = "force-dynamic";

export const GET = route<IdCtx>(async (_req, { params }) => {
  const id = requireUuid((await params).id);
  const a = await getAccount(await getDb(), id);
  if (!a) throw new HttpError(404, "Account not found");
  return json(a);
});

const Patch = z
  .object({
    name: z.string().trim().min(1).max(300),
    website: z.string().trim().max(300).nullable(),
    industry: z.string().trim().max(200).nullable(),
    description: z.string().max(4000).nullable(),
    status: z.enum(S.accountStatus.enumValues),
    ownerId: z.uuid().nullable(),
    tags: z.array(z.string().max(60)).max(50),
    notes: z.string().max(10000).nullable(),
    starred: z.boolean(),
    hqCountry: z.string().trim().max(60).nullable(),
    sizeBand: z.string().max(40).nullable(),
    /** stream: inbound. Business days before "No reply" (null = the global default in Settings). */
    noReplyDays: z.number().int().min(1).max(30).nullable(),
  })
  .partial()
  .strict();

export const PATCH = route<IdCtx>(async (req, { params }) => {
  const id = requireUuid((await params).id);
  const patch = await parseJson(req, Patch);
  if (Object.keys(patch).length === 0) throw new HttpError(400, "Nothing to update");
  if (patch.hqCountry) {
    const c = normalizeCountry(patch.hqCountry);
    if (!c) throw new HttpError(400, "Unknown hqCountry");
    patch.hqCountry = c;
  }
  const row = await updateAccount(await getDb(), id, patch);
  if (!row) throw new HttpError(404, "Account not found");
  return json(row);
});
