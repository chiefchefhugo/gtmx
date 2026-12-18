import { z } from "zod";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import * as S from "@/server/db/schema";
import { HttpError, json, parseJson, requireUuid, route, type IdCtx } from "@/server/http";

export const dynamic = "force-dynamic";

const Body = z.object({
  channel: z.enum(["note", "call", "linkedin", "meeting"]),
  direction: z.enum(S.direction.enumValues).optional(),
  occurredAt: z.coerce.date().optional(),
  subject: z.string().trim().max(300).nullish(),
  body: z.string().trim().min(1).max(20000),
  summary: z.string().trim().max(1000).nullish(),
  contactIds: z.array(z.uuid()).max(50).optional(),
  loggedById: z.uuid().nullish(),
});

/** Log a manual touch (note, call, LinkedIn message, meeting) on an account. */
export const POST = route<IdCtx>(async (req, { params }) => {
  const accountId = requireUuid((await params).id);
  const b = await parseJson(req, Body);
  const db = await getDb();
  const [acc] = await db.select({ id: S.accounts.id }).from(S.accounts).where(eq(S.accounts.id, accountId));
  if (!acc) throw new HttpError(404, "Account not found");
  const occurredAt = b.occurredAt ?? new Date();
  if (occurredAt.getTime() > Date.now() + 86_400_000) throw new HttpError(400, "occurredAt cannot be in the future");
  const direction = b.direction ?? (b.channel === "linkedin" || b.channel === "call" ? "outbound" : "internal");

  const row = await db.transaction(async (tx) => {
    const [i] = await tx
      .insert(S.interactions)
      .values({
        accountId,
        channel: b.channel,
        direction,
        occurredAt,
        subject: b.subject ?? null,
        body: b.body,
        summary: b.summary ?? null,
        loggedById: b.loggedById ?? null,
      })
      .returning();
    if (b.contactIds?.length) {
      const ids = [...new Set(b.contactIds)];
      const valid = await tx.select({ id: S.contacts.id }).from(S.contacts).where(sql`${S.contacts.id} in ${ids}`);
      if (valid.length) {
        await tx.insert(S.interactionContacts).values(valid.map((c) => ({ interactionId: i.id, contactId: c.id, role: "to" })));
        await tx
          .update(S.contacts)
          .set({ lastTouchAt: sql`greatest(coalesce(${S.contacts.lastTouchAt}, ${occurredAt.toISOString()}::timestamptz), ${occurredAt.toISOString()}::timestamptz)` })
          .where(sql`${S.contacts.id} in ${valid.map((v) => v.id)}`);
      }
    }
    await tx
      .update(S.accounts)
      .set({ lastTouchAt: sql`greatest(coalesce(${S.accounts.lastTouchAt}, ${occurredAt.toISOString()}::timestamptz), ${occurredAt.toISOString()}::timestamptz)` })
      .where(eq(S.accounts.id, accountId));
    return i;
  });
  return json(row, { status: 201 });
});
