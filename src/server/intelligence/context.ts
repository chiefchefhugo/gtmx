import { and, desc, eq, gt, isNull, or } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import type { DraftInput } from "../integrations/ai";
import { SINA_RE, TE_RE } from "./style";

/**
 * Gathers everything the drafter needs for one contact: non-expired facts,
 * memory, the learned style card, lines and angles already used with the
 * account, the latest research brief, and the Finnish register to use.
 * The drafts route can pass the result straight to getAi(db).draft().
 */
export async function buildDraftInput(
  db: Db,
  contactId: string,
  req: { channel: DraftInput["channel"]; language?: "en" | "fi"; steer?: string; slots?: string[]; essential?: boolean },
  now = new Date(),
): Promise<{ ok: true; input: DraftInput } | { ok: false; reason: "not_found" | "do_not_contact" }> {
  const [c] = await db.select().from(S.contacts).where(eq(S.contacts.id, contactId));
  if (!c || !c.accountId) return { ok: false, reason: "not_found" };
  if (c.doNotContact) return { ok: false, reason: "do_not_contact" };
  const accountId = c.accountId;
  const [[acc], facts, memory, products, [profile], prints, pastDrafts, [brief], inbound] = await Promise.all([
    db.select().from(S.accounts).where(eq(S.accounts.id, accountId)),
    db
      .select({ id: S.accountFacts.id, claim: S.accountFacts.claim })
      .from(S.accountFacts)
      .where(and(eq(S.accountFacts.accountId, accountId), or(isNull(S.accountFacts.expiresAt), gt(S.accountFacts.expiresAt, now))))
      .orderBy(desc(S.accountFacts.foundAt))
      .limit(20),
    db.select({ entry: S.accountMemory.entry }).from(S.accountMemory).where(eq(S.accountMemory.accountId, accountId)).orderBy(desc(S.accountMemory.createdAt)).limit(20),
    db.select({ name: S.products.name, oneLiner: S.products.oneLiner }).from(S.products).limit(5),
    db.select().from(S.voiceProfiles).limit(1),
    db.select().from(S.messageFingerprints).where(eq(S.messageFingerprints.accountId, accountId)).orderBy(desc(S.messageFingerprints.createdAt)).limit(10),
    db
      .select({ angle: S.drafts.angle, subject: S.drafts.subject })
      .from(S.drafts)
      .where(and(eq(S.drafts.accountId, accountId), eq(S.drafts.status, "sent")))
      .orderBy(desc(S.drafts.createdAt))
      .limit(10),
    db
      .select({ text: S.researchBriefs.text, staleAfter: S.researchBriefs.staleAfter })
      .from(S.researchBriefs)
      .where(eq(S.researchBriefs.accountId, accountId))
      .orderBy(desc(S.researchBriefs.generatedAt))
      .limit(1),
    db
      .select({ body: S.interactions.body })
      .from(S.interactions)
      .where(and(eq(S.interactions.accountId, accountId), eq(S.interactions.direction, "inbound")))
      .orderBy(desc(S.interactions.occurredAt))
      .limit(10),
  ]);

  const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => x?.trim()).filter((x): x is string => !!x))];
  const doNotRepeat = uniq([
    ...(profile?.bannedPhrases ?? []),
    ...prints.flatMap((p) => [...p.phrases, p.callToAction, p.proofPoint]),
    ...pastDrafts.map((d) => d.subject),
  ]);
  const recentAngles = uniq([...prints.map((p) => p.angle), ...pastDrafts.map((d) => d.angle)]).slice(0, 6);

  // Finnish register: formal unless the contact's side writes with sinä (or memory says so).
  const text = [...inbound.map((i) => i.body ?? ""), ...memory.map((m) => m.entry)].join("\n");
  const sina = text.match(SINA_RE)?.length ?? 0;
  const te = text.match(TE_RE)?.length ?? 0;
  const informalNote = /\b(informal|sinuttelu|first-name terms|use sinä)\b/i.test(memory.map((m) => m.entry).join("\n"));
  const formality: DraftInput["formality"] = informalNote || sina > te ? "informal" : "formal";

  const language = req.language ?? (c.language === "fi" ? "fi" : profile?.defaultLanguage === "fi" ? "fi" : "en");
  const styleCard = profile?.styleCard?.trim() || (profile?.rules ?? []).map((r) => `- ${r.rule}`).join("\n");
  return {
    ok: true,
    input: {
      accountId,
      contactName: c.fullName,
      contactTitle: c.title,
      language,
      channel: req.channel,
      styleCard,
      facts,
      memory: memory.map((m) => m.entry),
      doNotRepeat,
      products,
      slots: req.slots,
      steer: req.steer,
      account: acc ? { name: acc.name, industry: acc.industry, country: acc.hqCountry } : undefined,
      researchBrief: brief && (!brief.staleAfter || brief.staleAfter > now) ? brief.text : undefined,
      recentAngles,
      formality,
      essential: req.essential,
    },
  };
}
