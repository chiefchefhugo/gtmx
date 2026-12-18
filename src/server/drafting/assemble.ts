/**
 * The one path that assembles the grounded DraftInput for one contact:
 * the learned style card (voice_profiles.style_card, falling back to the
 * rules), non-expired facts (plus facts derived from the business drivers
 * that apply to the account, see getAccountDrivers), account memory, past interactions, the latest fresh research brief,
 * angles already used with the account, the Finnish register, doNotRepeat from
 * fingerprints of recent sent mail, the product library ranked by industry and
 * driver fit, and the sender from the Settings profile.
 */
import { and, asc, desc, eq, gt, gte, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";
import type { DraftInput } from "../integrations/ai/types";
import { countryName, type DraftChannel, type DraftLanguage } from "./constants";
import { SINA_RE, TE_RE } from "../intelligence/style";
import { opening } from "./gate";
import { getSenderSettings } from "./sender";
import { loadFitAccount, rankFit } from "../library/fit";
import { getAccountDrivers } from "../drivers/account";
import { londonBusinessDaysBetween } from "../followups/noreply";

export type AssembleOptions = {
  contactId: string;
  channel?: DraftChannel;
  language?: DraftLanguage;
  angle?: string | null;
  steer?: string | null;
  slots?: string[];
  /** false marks a batch/background draft (refused first when the AI budget is spent). */
  essential?: boolean;
  /** stream: inbound. The seller's unanswered email this draft follows up (No reply on Today). */
  replyToInteractionId?: string | null;
  /** stream: campaigns. The campaign's driver leads, ahead of nearer ones. */
  leadDriverId?: string | null;
  now?: Date;
};

export type FactRef = {
  id: string;
  claim: string;
  source: string;
  sourceUrl: string | null;
  category: string | null;
  foundAt: Date | null;
  kind: "account" | "trigger";
};

export type Assembled = {
  input: DraftInput;
  contact: typeof S.contacts.$inferSelect;
  account: typeof S.accounts.$inferSelect;
  facts: FactRef[];
  /** Openings of the last 200 sent messages, newest first (for the similarity gate). */
  recentOpenings: string[];
  bannedPhrases: string[];
};

export const shortName = (name: string) => name.replace(/,?\s+(Oyj|Oy|Ab|AB|Ltd|GmbH|Inc\.?|plc|AS|A\/S)$/, "").trim();

const longDate = (iso: string, lang: DraftLanguage) =>
  new Intl.DateTimeFormat(lang === "fi" ? "fi-FI" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso));

/** "Germany e-invoicing (Issue: turnover above EUR 800,000)". */
const driverWhat = (d: { name: string; phase: string | null }) => (d.phase ? `${d.name} (${d.phase})` : d.name);

/** One-line, citable claim for a driver that applies to the account. */
export function driverClaim(d: { name: string; phase: string | null; date: string | null; countries: string[]; entityNames: string[]; kind: "driver" | "trigger" }): string {
  const what = driverWhat(d);
  if (d.kind === "trigger") return d.date ? `${what} (${longDate(d.date, "en")}).` : `${what}.`;
  const where = d.countries.map((c) => countryName(c)).join(", ");
  const who = d.countries.length ? `${d.entityNames[0] ? `${d.entityNames[0]} operates` : "Has an entity"} in ${where}, where ` : "";
  if (!d.date) return `${who ? who : ""}${what} is under way.`.replace(/^./, (c) => c.toUpperCase());
  return `${who}${what} takes effect on ${longDate(d.date, "en")}.`.replace(/^./, (c) => c.toUpperCase());
}

export async function assembleDraftInput(db: Db, o: AssembleOptions): Promise<Assembled> {
  const now = o.now ?? new Date();
  const today = now.toISOString().slice(0, 10);
  const [contact] = await db.select().from(S.contacts).where(eq(S.contacts.id, o.contactId));
  if (!contact || !contact.accountId) throw new HttpError(404, "Contact not found or not linked to an account");
  if (contact.doNotContact) throw new HttpError(409, "This person asked not to be contacted");
  if (contact.status !== "active") throw new HttpError(409, contact.status === "left" ? "This person has left the company" : "This address bounced");
  const accountId = contact.accountId;

  const [[account], factRows, memory, past, driverRows, productRows, [profile], sender, accountFps, recentFps, sent, sentDrafts, [brief], inbound] = await Promise.all([
    db.select().from(S.accounts).where(eq(S.accounts.id, accountId)),
    db
      .select()
      .from(S.accountFacts)
      .where(and(eq(S.accountFacts.accountId, accountId), or(isNull(S.accountFacts.expiresAt), gt(S.accountFacts.expiresAt, now))))
      .orderBy(desc(S.accountFacts.foundAt))
      .limit(20),
    db.select({ entry: S.accountMemory.entry }).from(S.accountMemory).where(eq(S.accountMemory.accountId, accountId)).orderBy(desc(S.accountMemory.createdAt)).limit(10),
    db
      .select({ id: S.interactions.id, at: S.interactions.occurredAt, channel: S.interactions.channel, direction: S.interactions.direction, subject: S.interactions.subject, summary: S.interactions.summary })
      .from(S.interactions)
      // stream: inbound. Mail waiting in the Review tray (possible injection, unconfirmed changes) never reaches a draft.
      .where(and(eq(S.interactions.accountId, accountId), eq(S.interactions.needsReview, false)))
      .orderBy(desc(S.interactions.occurredAt))
      .limit(8),
    getAccountDrivers(db, accountId, { now, horizonDays: 730 }),
    db.select().from(S.products),
    db.select().from(S.voiceProfiles).limit(1),
    getSenderSettings(db),
    db.select().from(S.messageFingerprints).where(eq(S.messageFingerprints.accountId, accountId)).orderBy(desc(S.messageFingerprints.createdAt)).limit(20),
    db.select().from(S.messageFingerprints).orderBy(desc(S.messageFingerprints.createdAt)).limit(30),
    db
      .select({ body: S.interactions.body })
      .from(S.interactions)
      .where(and(eq(S.interactions.direction, "outbound"), inArray(S.interactions.channel, ["email", "linkedin"]), sql`${S.interactions.body} is not null`))
      .orderBy(desc(S.interactions.occurredAt))
      .limit(200),
    db
      .select({ angle: S.drafts.angle, subject: S.drafts.subject })
      .from(S.drafts)
      .where(and(eq(S.drafts.accountId, accountId), eq(S.drafts.status, "sent")))
      .orderBy(desc(S.drafts.updatedAt))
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
  if (!account) throw new HttpError(404, "Account not found");

  const language: DraftLanguage = o.language ?? (contact.language === "fi" ? "fi" : contact.language === "en" ? "en" : sender.language);

  // Drivers: one per name (the nearest phase), most pressing first; past-dated triggers stay as context.
  const seenName = new Set<string>();
  const leadFirst = o.leadDriverId ? [...driverRows].sort((x, y) => Number(y.id === o.leadDriverId) - Number(x.id === o.leadDriverId)) : driverRows; // stream: campaigns
  const drivers = leadFirst.filter((d) => (d.daysTo === null || d.daysTo >= 0 || d.kind === "trigger") && !seenName.has(d.name) && !!seenName.add(d.name)).slice(0, 4);

  const facts: FactRef[] = [
    ...factRows.map((f) => ({ id: f.id, claim: f.claim, source: f.source, sourceUrl: f.sourceUrl, category: f.category, foundAt: f.foundAt, kind: "account" as const })),
    ...drivers.slice(0, 2).map((d) => ({
      id: `driver:${d.id}`,
      claim: driverClaim(d),
      source: d.kind === "trigger" ? "trigger" : "driver",
      sourceUrl: d.sourceUrl,
      category: "driver",
      foundAt: null,
      kind: "trigger" as const,
    })),
  ];

  const bannedPhrases = profile?.bannedPhrases ?? [];
  const doNotRepeat = dedupe([
    ...bannedPhrases,
    ...accountFps.flatMap((f) => [...f.phrases, f.callToAction ?? "", f.proofPoint ?? ""]),
    ...sentDrafts.map((d) => d.subject ?? ""),
    ...recentFps.flatMap((f) => f.phrases.slice(0, 1)),
  ]).slice(0, 40);

  // Angles already used with this account (sent drafts first, then fingerprints), newest first.
  const recentAngles = dedupe([...sentDrafts.map((d) => d.angle ?? ""), ...accountFps.map((f) => f.angle ?? "")]).slice(0, 6);

  // Finnish register: formal unless the contact's side writes with sinä (or memory says so).
  const memoryText = memory.map((m) => m.entry).join("\n");
  const theirText = [...inbound.map((i) => i.body ?? ""), memoryText].join("\n");
  const sina = theirText.match(SINA_RE)?.length ?? 0;
  const te = theirText.match(TE_RE)?.length ?? 0;
  const informalNote = /\b(informal|sinuttelu|first-name terms|use sinä)\b/i.test(memoryText);
  const formality: DraftInput["formality"] = informalNote || sina > te ? "informal" : "formal";

  const recentOpenings = dedupe([...recentFps.flatMap((f) => f.phrases.slice(0, 1)), ...sent.map((s) => opening(s.body ?? ""))]).slice(0, 200);

  // library stream: fit scoring (industry, size, drivers it answers, known pains); seeded examples never reach a draft.
  const fitAccount = (await loadFitAccount(db, accountId, now, o.angle ?? undefined))!;
  const products = rankFit(productRows.filter((p) => !p.isExample), fitAccount)
    .slice(0, 2)
    .map(({ product: p }) => ({ name: p.name, oneLiner: p.oneLiner, proofPoints: p.proofPoints.slice(0, 2) }));

  // The learned card wins; the hand-written rules (and one example) are the fallback.
  const styleCard = profile?.styleCard?.trim() || [
    ...(profile?.rules ?? []).map((r) => `- ${r.rule}${r.example ? ` (e.g. "${r.example}")` : ""}`),
    ...(profile?.examples ?? []).slice(0, 1).map((e) => `Example of my writing:\n${e}`),
  ].join("\n");

  const input: DraftInput = {
    accountId,
    contactName: contact.fullName,
    contactTitle: contact.title,
    language,
    channel: o.channel ?? "email",
    styleCard,
    facts: facts.map((f) => ({ id: f.id, claim: f.claim })),
    memory: memory.map((m) => m.entry),
    doNotRepeat,
    products,
    slots: o.slots?.length ? o.slots : undefined,
    steer: o.steer?.trim() || undefined,
    accountName: shortName(account.name),
    accountIndustry: account.industry,
    angle: o.angle && o.angle !== "auto" ? o.angle : undefined,
    drivers: drivers.map((d) => ({
      name: d.name,
      label: d.label,
      date: d.date,
      phase: d.phase,
      countries: d.countries,
      countryName: d.countries.length ? d.countries.map((c) => countryName(c, language)).join(", ") : null,
      entityName: d.entityNames[0] ?? null,
    })),
    pastInteractions: past.map((p) => ({
      id: p.id,
      date: p.at.toISOString().slice(0, 10),
      channel: p.channel,
      direction: p.direction,
      summary: p.summary ?? p.subject ?? "",
    })),
    senderName: sender.firstName,
    sellerOffer: sender.sells || undefined,
    account: { name: account.name, industry: account.industry, country: account.hqCountry },
    researchBrief: brief && (!brief.staleAfter || brief.staleAfter > now) ? brief.text : undefined,
    recentAngles,
    formality,
    essential: o.essential,
  };
  // stream: inbound. Follow-up to an unanswered email: give the drafter the email itself, make sure it can
  // cite it, and never let it open the same way.
  if (o.replyToInteractionId) {
    const [r] = await db
      .select()
      .from(S.interactions)
      .where(and(eq(S.interactions.id, o.replyToInteractionId), eq(S.interactions.accountId, accountId), eq(S.interactions.direction, "outbound")));
    if (r) {
      const date = r.occurredAt.toISOString().slice(0, 10);
      const open = opening(r.body ?? "");
      input.replyTo = { id: r.id, date, subject: r.subject ?? "", body: (r.body ?? "").slice(0, 2000), opening: open, businessDaysAgo: londonBusinessDaysBetween(r.occurredAt, now) };
      input.angle = "follow_up";
      if (!input.pastInteractions?.some((p) => p.id === r.id)) {
        input.pastInteractions = [{ id: r.id, date, channel: r.channel, direction: r.direction, summary: r.summary ?? r.subject ?? "" }, ...(input.pastInteractions ?? [])];
      }
      input.avoidOpenings = dedupe([open, ...(input.avoidOpenings ?? [])]).filter(Boolean);
      if (open && !recentOpenings.includes(open)) recentOpenings.unshift(open);
    }
  }
  return { input, contact, account, facts, recentOpenings, bannedPhrases };
}

function dedupe(xs: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of xs) {
    const k = x.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(x.trim());
  }
  return out;
}
