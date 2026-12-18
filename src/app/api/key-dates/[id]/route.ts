import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import * as S from "@/server/db/schema";
import { HttpError, json, parseJson, requireUuid, route, type IdCtx } from "@/server/http";

export const dynamic = "force-dynamic";

const Patch = z
  .object({ status: z.enum(S.keyDateStatus.enumValues), date: z.iso.date() })
  .partial()
  .strict();

export const PATCH = route<IdCtx>(async (req, { params }) => {
  const id = requireUuid((await params).id);
  const patch = await parseJson(req, Patch);
  if (Object.keys(patch).length === 0) throw new HttpError(400, "Nothing to update");
  const [row] = await (await getDb()).update(S.keyDates).set(patch).where(eq(S.keyDates.id, id)).returning();
  if (!row) throw new HttpError(404, "Key date not found");
  return json(row);
});
