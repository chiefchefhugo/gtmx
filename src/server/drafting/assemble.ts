/**
 * The one path that assembles the grounded DraftInput for one contact:
 * the learned style card (voice_profiles.style_card, falling back to the
 * rules), non-expired facts (plus mandate facts derived from the triggers
 * table), account memory, past interactions, the latest fresh research brief,
 * angles already used with the account, the Finnish register, doNotRepeat from
 * fingerprints of recent sent mail, the product library ranked by industry and
 * mandate fit, and the sender from the Settings profile.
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

export type AssembleOptions = {
  contactId: string;
  channel?: DraftChannel;
  language?: DraftLanguage;
  angle?: string | null;
  steer?: string | null;
  slots?: string[];
  /** false marks a batch/background draft (refused first when the AI budget is spent). */
  essential?: boolean;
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

/** Mandate title "Germany: e-invoice issuing obligation for ..." -> "e-invoice issuing obligation for ...". */
const mandateWhat = (title: string) => title.replace(/^[^:]{2,40}:\s*/, "");

export async function assembleDraftInput(db: Db, o: AssembleOptions): Promise<Assembled> {
  const now = o.now ?? new Date();
  const today = now.toISOString().slice(0, 10);
  const [contact] = await db.select().from(S.contacts).where(eq(S.contacts.id, o.contactId));
  if (!contact || !contact.accountId) throw new HttpError(404, "Contact not found or not linked to an account");
  if (contact.doNotContact) throw new HttpError(409, "This person asked not to be contacted");
  if (contact.status !== "active") throw new HttpError(409, contact.status === "left" ? "This person has left the company" : "This address bounced");
  const accountId = contact.accountId;

  const [[account], factRows, memory, past, mandateRows, productRows, [profile], sender, accountFps, recentFps, sent, sentDrafts, [brief], inbound] = await Promise.all([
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
      .where(eq(S.interactions.accountId, accountId))
      .orderBy(desc(S.interactions.occurredAt))
      .limit(8),
    db
      .select({ id: S.triggers.id, country: S.triggers.country, date: S.triggers.date, title: S.triggers.title, entityName: S.accountLocations.entityName })
      .from(S.accountLocations)
      .innerJoin(S.triggers, and(eq(S.triggers.country, S.accountLocations.country), eq(S.triggers.type, "mandate")))
      .where(and(eq(S.accountLocations.accountId, accountId), gte(S.triggers.date, today)))
      .orderBy(asc(S.triggers.date))
      .limit(6),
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

  // One mandate per country, nearest first.
  const seenCountry = new Set<string>();
  const mandates = mandateRows
    .filter((m) => m.country && m.date && !seenCountry.has(m.country) && seenCountry.add(m.country))
    .map((m) => ({ id: m.id, country: m.country!, countryName: countryName(m.country!, language), date: m.date!, title: m.title, entityName: m.entityName }));

  const facts: FactRef[] = [
    ...factRows.map((f) => ({ id: f.id, claim: f.claim, source: f.source, sourceUrl: f.sourceUrl, category: f.category, foundAt: f.foundAt, kind: "account" as const })),
    ...mandates.slice(0, 2).map((m) => ({
      id: `mandate:${m.id}`,
      claim: `${m.entityName ? `${m.entityName} operates` : "Has an entity"} in ${countryName(m.country)}, where the ${mandateWhat(m.title)} applies from ${longDate(m.date, "en")}.`,
      source: "trigger",
      sourceUrl: null,
      category: "mandate",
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

  const products = rankProducts(productRows, {
    industry: account.industry,
    mandateCountries: mandates.map((m) => m.country),
    angle: o.angle ?? undefined,
  })
    .slice(0, 2)
    .map((p) => ({ name: p.name, oneLiner: p.oneLiner, proofPoints: p.proofPoints.slice(0, 2) }));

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
    mandates: mandates.map(({ country, countryName: cn, date, title, entityName }) => ({ country, countryName: cn, date, title, entityName })),
    pastInteractions: past.map((p) => ({
      id: p.id,
      date: p.at.toISOString().slice(0, 10),
      channel: p.channel,
      direction: p.direction,
      summary: p.summary ?? p.subject ?? "",
    })),
    senderName: sender.firstName,
    account: { name: account.name, industry: account.industry, country: account.hqCountry },
    researchBrief: brief && (!brief.staleAfter || brief.staleAfter > now) ? brief.text : undefined,
    recentAngles,
    formality,
    essential: o.essential,
  };
  return { input, contact, account, facts, recentOpenings, bannedPhrases };
}

type ProductRow = typeof S.products.$inferSelect;

/** Product library match: mandate countries the account operates in, industry words, and the chosen angle. */
export function rankProducts(rows: ProductRow[], ctx: { industry?: string | null; mandateCountries: string[]; angle?: string }): ProductRow[] {
  const industry = (ctx.industry ?? "").toLowerCase();
  const score = (p: ProductRow) => {
    let s = 0;
    const overlap = p.countries.filter((c) => ctx.mandateCountries.includes(c)).length;
    s += overlap * 2;
    const text = `${p.whoItFits ?? ""} ${p.triggers.join(" ")} ${p.oneLiner}`.toLowerCase();
    if (ctx.mandateCountries.length && /mandate/.test(text)) s += 2;
    if (industry && industry.split(/\s+/).some((w) => w.length > 3 && text.includes(w))) s += 2;
    if (ctx.angle === "ap_pain" && /invoice|payable|manual/.test(text)) s += 3;
    if (ctx.angle === "erp" && /erp/.test(text)) s += 3;
    if (ctx.angle === "mandate" && /mandate/.test(text)) s += 3;
    return s;
  };
  return [...rows].map((p) => ({ p, s: score(p) })).sort((a, b) => b.s - a.s || a.p.name.localeCompare(b.p.name)).map((x) => x.p);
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
