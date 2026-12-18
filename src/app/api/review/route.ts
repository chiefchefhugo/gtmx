import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import * as S from "@/server/db/schema";
import { HttpError, json, parseJson, route } from "@/server/http";

export const dynamic = "force-dynamic";

/** Review tray: mail that could not be matched to an account, or was classified with low confidence. */
export const GET = route(async () => {
  const db = await getDb();
  return json(await db.select().from(S.interactions).where(eq(S.interactions.needsReview, true)).orderBy(desc(S.interactions.occurredAt)).limit(100));
});

/** Link a reviewed message to an account (one tap) or dismiss it. */
export const POST = route(async (req) => {
  const body = await parseJson(req, z.object({ interactionId: z.uuid(), accountId: z.uuid().nullable(), dismiss: z.boolean().optional() }));
  const db = await getDb();
  if (body.dismiss) {
    await db.delete(S.interactions).where(eq(S.interactions.id, body.interactionId));
    return json({ ok: true });
  }
  if (!body.accountId) throw new HttpError(400, "accountId is required unless dismissing");
  const [row] = await db
    .update(S.interactions)
    .set({ accountId: body.accountId, needsReview: false })
    .where(eq(S.interactions.id, body.interactionId))
    .returning();
  if (!row) throw new HttpError(404, "Not found");
  return json(row);
});
