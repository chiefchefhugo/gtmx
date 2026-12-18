import { and, desc, eq, gt, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import * as S from "@/server/db/schema";
import { HttpError, json, parseJson, route } from "@/server/http";
import { getAi } from "@/server/integrations/ai";

export const dynamic = "force-dynamic";

/**
 * Create a draft for a contact. Gathers the grounded inputs (non-expired facts,
 * account memory, products, banned phrases) and calls the AI layer, which is a
 * clearly marked stub until the intelligence thread's drafter lands.
 */
export const POST = route(async (req) => {
  const b = await parseJson(
    req,
    z.object({
      contactId: z.uuid(),
      channel: z.enum(["email", "linkedin", "call"]).default("email"),
      language: z.enum(["en", "fi"]).optional(),
      steer: z.string().max(1000).optional(),
      slots: z.array(z.string()).max(4).optional(),
    }),
  );
  const db = await getDb();
  const [c] = await db.select().from(S.contacts).where(eq(S.contacts.id, b.contactId));
  if (!c || !c.accountId) throw new HttpError(404, "Contact not found or not linked to an account");
  if (c.doNotContact) throw new HttpError(409, "This person asked not to be contacted");
  const now = new Date();
  const [facts, memory, products, [profile]] = await Promise.all([
    db
      .select({ id: S.accountFacts.id, claim: S.accountFacts.claim })
      .from(S.accountFacts)
      .where(and(eq(S.accountFacts.accountId, c.accountId), or(isNull(S.accountFacts.expiresAt), gt(S.accountFacts.expiresAt, now))))
      .orderBy(desc(S.accountFacts.foundAt))
      .limit(20),
    db.select({ entry: S.accountMemory.entry }).from(S.accountMemory).where(eq(S.accountMemory.accountId, c.accountId)).orderBy(desc(S.accountMemory.createdAt)).limit(20),
    db.select({ name: S.products.name, oneLiner: S.products.oneLiner }).from(S.products).limit(5),
    db.select().from(S.voiceProfiles).limit(1),
  ]);
  const language = b.language ?? (c.language === "fi" ? "fi" : (profile?.defaultLanguage === "fi" ? "fi" : "en"));
  const out = await getAi(db).draft({
    accountId: c.accountId,
    contactName: c.fullName,
    contactTitle: c.title,
    language,
    channel: b.channel,
    styleCard: (profile?.rules ?? []).map((r) => `- ${r.rule}`).join("\n"),
    facts,
    memory: memory.map((m) => m.entry),
    doNotRepeat: profile?.bannedPhrases ?? [],
    products,
    slots: b.slots,
    steer: b.steer,
  });
  if (out.status !== "ok") return json(out, { status: 422 });
  const [draft] = await db
    .insert(S.drafts)
    .values({
      accountId: c.accountId,
      contactId: c.id,
      channel: b.channel,
      language,
      angle: out.angleUsed,
      subject: out.subject,
      text: out.body,
      sources: out.factIds.map((id) => ({ kind: "account" as const, id, label: facts.find((f) => f.id === id)?.claim.slice(0, 80) ?? id })),
      model: out.model,
    })
    .returning();
  return json({ draft, noteForSeller: out.noteForSeller }, { status: 201 });
});
