/**
 * GDPR per person: export one contact's data, and erase them.
 *
 * Erase deletes the contact row, unlinks them from every interaction (the account's history stays,
 * without them), and removes their name and email from free text: memory, facts, interaction text,
 * drafts, tasks, key dates and message fingerprints. The audit row keeps only a hash of the contact id.
 */
import { createHash } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";

export const REDACTED = "[erased]";

export const eraseConfirmation = (c: { fullName: string }) => c.fullName.trim();

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type Needles = { general: RegExp[]; direct: RegExp[] };

/** General: full name and email anywhere. Direct: also first/last name alone, in rows that are only about this person. */
export function needlesFor(c: typeof S.contacts.$inferSelect): Needles {
  const full = c.fullName.trim();
  const first = c.firstName?.trim();
  const last = c.lastName?.trim();
  const general = new Set<string>([full]);
  if (first && last) {
    general.add(`${first} ${last}`);
    general.add(`${last}, ${first}`);
  }
  if (c.email) general.add(c.email);
  if (c.phone && c.phone.replace(/\D/g, "").length >= 6) general.add(c.phone);
  if (c.linkedinUrl) general.add(c.linkedinUrl);
  const direct = new Set(general);
  if (first && first.length >= 2) direct.add(first);
  if (last && last.length >= 3) direct.add(last);
  const mk = (xs: Set<string>) =>
    [...xs]
      .filter((x) => x.length >= 2)
      .sort((a, b) => b.length - a.length)
      .map((x) => new RegExp(/^\w/.test(x) ? `\\b${esc(x)}` + (/\w$/.test(x) ? "\\b" : "") : esc(x), "giu"));
  return { general: mk(general), direct: mk(direct) };
}

const scrub = (s: string | null, res: RegExp[]) => (s == null ? s : res.reduce((t, r) => t.replace(r, REDACTED), s));
const scrubAll = (xs: string[], res: RegExp[]) => xs.map((x) => scrub(x, res) as string);
const hits = (s: string | null | undefined, res: RegExp[]) => !!s && res.some((r) => ((r.lastIndex = 0), r.test(s)));

export async function exportContact(db: Db, contactId: string, now = new Date()) {
  const [contact] = await db.select().from(S.contacts).where(eq(S.contacts.id, contactId));
  if (!contact) throw new HttpError(404, "Contact not found");
  const links = await db.select().from(S.interactionContacts).where(eq(S.interactionContacts.contactId, contactId));
  const ids = links.map((l) => l.interactionId);
  const [interactions, facts, keyDates, tasks, drafts, opps, account] = await Promise.all([
    ids.length ? db.select().from(S.interactions).where(inArray(S.interactions.id, ids)) : Promise.resolve([]),
    db.select().from(S.accountFacts).where(eq(S.accountFacts.contactId, contactId)),
    db.select().from(S.keyDates).where(eq(S.keyDates.contactId, contactId)),
    db.select().from(S.tasks).where(eq(S.tasks.contactId, contactId)),
    db.select().from(S.drafts).where(eq(S.drafts.contactId, contactId)),
    db.select().from(S.opportunities).where(eq(S.opportunities.contactId, contactId)),
    contact.accountId ? db.select({ id: S.accounts.id, name: S.accounts.name }).from(S.accounts).where(eq(S.accounts.id, contact.accountId)) : Promise.resolve([]),
  ]);
  const needles = needlesFor(contact);
  const mem = contact.accountId ? await db.select().from(S.accountMemory).where(eq(S.accountMemory.accountId, contact.accountId)) : [];
  await db.insert(S.privacyLog).values({ action: "export", subjectSha256: sha(contactId), details: { interactions: interactions.length } });
  return {
    format: "gtmx-contact-export",
    version: 1,
    exportedAt: now.toISOString(),
    note: "Everything GTMx stores about this person.",
    contact,
    account: account[0] ?? null,
    interactions: interactions.map((i) => ({ ...i, role: links.find((l) => l.interactionId === i.id)?.role })),
    facts,
    keyDates,
    tasks,
    drafts,
    opportunities: opps,
    memoryMentions: mem.filter((m) => hits(m.entry, needles.general)).map((m) => ({ id: m.id, entry: m.entry, createdAt: m.createdAt })),
  };
}

export type EraseResult = { erased: true; counts: Record<string, number> };

export async function eraseContact(db: Db, contactId: string, confirmation: string): Promise<EraseResult> {
  const [c] = await db.select().from(S.contacts).where(eq(S.contacts.id, contactId));
  if (!c) throw new HttpError(404, "Contact not found");
  if (confirmation.trim().toLowerCase() !== eraseConfirmation(c).toLowerCase()) throw new HttpError(400, `Type the person's full name (${eraseConfirmation(c)}) to confirm`);
  const { general, direct } = needlesFor(c);
  const counts: Record<string, number> = {};
  const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);

  await db.transaction(async (tx) => {
    const links = await tx.select().from(S.interactionContacts).where(eq(S.interactionContacts.contactId, contactId));
    const mine = new Set(links.map((l) => l.interactionId));
    // On interactions they took part in, first and last name alone are scrubbed too.
    const soleOf = (id: string) => mine.has(id);

    // Interactions: text that mentions them.
    for (const i of await tx.select().from(S.interactions)) {
      const res = soleOf(i.id) ? direct : general;
      if ([i.subject, i.body, i.summary, i.outcome].some((t) => hits(t, res)) || i.tags.some((t) => hits(t, res))) {
        await tx
          .update(S.interactions)
          .set({ subject: scrub(i.subject, res), body: scrub(i.body, res), summary: scrub(i.summary, res), outcome: scrub(i.outcome, res), tags: scrubAll(i.tags, res) })
          .where(eq(S.interactions.id, i.id));
        bump("interactions");
      }
    }
    // Memory and facts: free text anywhere. Facts tied to this person also lose first/last name.
    for (const m of await tx.select().from(S.accountMemory)) {
      if (hits(m.entry, general)) {
        await tx.update(S.accountMemory).set({ entry: scrub(m.entry, general)! }).where(eq(S.accountMemory.id, m.id));
        bump("memory");
      }
    }
    for (const f of await tx.select().from(S.accountFacts)) {
      const res = f.contactId === contactId ? direct : general;
      if (hits(f.claim, res) || hits(f.sourceUrl, general)) {
        await tx.update(S.accountFacts).set({ claim: scrub(f.claim, res)!, sourceUrl: scrub(f.sourceUrl, general) }).where(eq(S.accountFacts.id, f.id));
        bump("facts");
      }
    }
    // Drafts and versions for this person lose first/last name too.
    for (const d of await tx.select().from(S.drafts)) {
      const res = d.contactId === contactId ? direct : general;
      if ([d.subject, d.text, d.finalText].some((t) => hits(t, res))) {
        await tx.update(S.drafts).set({ subject: scrub(d.subject, res), text: scrub(d.text, res)!, finalText: scrub(d.finalText, res) }).where(eq(S.drafts.id, d.id));
        bump("drafts");
      }
    }
    const draftIds = new Map((await tx.select({ id: S.drafts.id, contactId: S.drafts.contactId }).from(S.drafts)).map((d) => [d.id, d.contactId]));
    for (const v of await tx.select().from(S.draftVersions)) {
      const res = draftIds.get(v.draftId) === contactId ? direct : general;
      if ([v.subject, v.text, v.steer].some((t) => hits(t, res))) {
        await tx.update(S.draftVersions).set({ subject: scrub(v.subject, res), text: scrub(v.text, res)!, steer: scrub(v.steer, res) }).where(eq(S.draftVersions.id, v.id));
        bump("draft_versions");
      }
    }
    for (const t of await tx.select().from(S.tasks)) {
      const res = t.contactId === contactId ? direct : general;
      if (hits(t.title, res) || hits(t.context, res)) {
        await tx.update(S.tasks).set({ title: scrub(t.title, res)!, context: scrub(t.context, res) }).where(eq(S.tasks.id, t.id));
        bump("tasks");
      }
    }
    for (const k of await tx.select().from(S.keyDates)) {
      const res = k.contactId === contactId ? direct : general;
      if (hits(k.reason, res)) {
        await tx.update(S.keyDates).set({ reason: scrub(k.reason, res)! }).where(eq(S.keyDates.id, k.id));
        bump("key_dates");
      }
    }
    // Fingerprints: phrases, proof point, call to action.
    for (const f of await tx.select().from(S.messageFingerprints)) {
      const res = mine.has(f.interactionId) ? direct : general;
      if (f.phrases.some((p) => hits(p, res)) || hits(f.proofPoint, res) || hits(f.callToAction, res)) {
        await tx
          .update(S.messageFingerprints)
          .set({ phrases: scrubAll(f.phrases, res), proofPoint: scrub(f.proofPoint, res), callToAction: scrub(f.callToAction, res) })
          .where(eq(S.messageFingerprints.id, f.id));
        bump("fingerprints");
      }
    }
    // Opportunities and notes that name them.
    for (const o of await tx.select().from(S.opportunities)) {
      if (hits(o.nextStep, general) || hits(o.closedReason, general)) {
        await tx.update(S.opportunities).set({ nextStep: scrub(o.nextStep, general), closedReason: scrub(o.closedReason, general) }).where(eq(S.opportunities.id, o.id));
        bump("opportunities");
      }
    }
    if (c.accountId) {
      const [a] = await tx.select().from(S.accounts).where(eq(S.accounts.id, c.accountId));
      if (a && hits(a.notes, general)) await tx.update(S.accounts).set({ notes: scrub(a.notes, general) }).where(eq(S.accounts.id, a.id));
    }

    // Unlink, then delete. FKs set contact ids to null on drafts, tasks, facts, key dates, opportunities.
    await tx.delete(S.interactionContacts).where(eq(S.interactionContacts.contactId, contactId));
    counts.unlinkedInteractions = links.length;
    await tx.delete(S.contacts).where(eq(S.contacts.id, contactId));
    await tx.insert(S.privacyLog).values({ action: "erase", subjectSha256: sha(contactId), details: counts });
  });
  return { erased: true, counts };
}
