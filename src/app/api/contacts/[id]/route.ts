import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import * as S from "@/server/db/schema";
import { HttpError, json, parseJson, requireUuid, route, type IdCtx } from "@/server/http";
import { normalizeEmail, seniorityFromTitle } from "@/server/lib/normalize";

export const dynamic = "force-dynamic";

const Patch = z
  .object({
    title: z.string().trim().max(200).nullable(),
    email: z.string().trim().max(320).nullable(),
    phone: z.string().trim().max(60).nullable(),
    status: z.enum(S.contactStatus.enumValues),
    doNotContact: z.boolean(),
    language: z.enum(S.language.enumValues).nullable(),
    accountId: z.uuid().nullable(),
  })
  .partial()
  .strict();

export const PATCH = route<IdCtx>(async (req, { params }) => {
  const id = requireUuid((await params).id);
  const b = await parseJson(req, Patch);
  if (Object.keys(b).length === 0) throw new HttpError(400, "Nothing to update");
  const db = await getDb();
  const set: Partial<typeof S.contacts.$inferInsert> = { ...b };
  if (b.email !== undefined) {
    set.email = b.email ? normalizeEmail(b.email) : null;
    if (b.email && !set.email) throw new HttpError(400, "Invalid email");
    if (set.email) {
      const [dup] = await db.select({ id: S.contacts.id }).from(S.contacts).where(eq(S.contacts.email, set.email));
      if (dup && dup.id !== id) throw new HttpError(409, "A contact with this email already exists");
    }
  }
  if (b.title !== undefined) set.seniority = seniorityFromTitle(b.title);
  if (b.accountId) {
    const [a] = await db.select({ id: S.accounts.id }).from(S.accounts).where(eq(S.accounts.id, b.accountId));
    if (!a) throw new HttpError(400, "Unknown accountId");
  }
  const [row] = await db.update(S.contacts).set(set).where(eq(S.contacts.id, id)).returning();
  if (!row) throw new HttpError(404, "Contact not found");
  return json(row);
});
