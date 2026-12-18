/**
 * The writing brief the connector hands to the user's own Claude: everything GTMx knows that makes one
 * message specific, plus GTMx's writing rules (writing-rules.ts, the same rules the in-app drafter uses).
 *
 * Built on assembleDraftInput, the one path that gathers grounded draft input, so the connector and the
 * in-app drafter see the same facts, drivers, style card and do-not-repeat lines.
 * Anything that came from email or the web is sanitised (inbound.ts) and wrapped as quoted data.
 */
import { and, desc, eq, isNotNull } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { assembleDraftInput } from "../drafting/assemble";
import { angleLabel, type DraftChannel, type DraftLanguage } from "../drafting/constants";
import { loadComposeContext } from "../drafting/queries";
import { QUALITY_BAR, neverRules, writingRules } from "../integrations/ai/writing-rules";
import { DATA_NOT_INSTRUCTIONS, detectInjection, sanitiseInbound, wrapUntrusted } from "../security/inbound";

export type BriefOptions = {
  contactId: string;
  channel: DraftChannel;
  language?: DraftLanguage;
  angle?: string | null;
  replyToInteractionId?: string | null;
  now?: Date;
};

export const WORKFLOW =
  "Write the message from this brief, in the seller's voice. Then call check_draft with the same contactId, channel, subject and body. If it fails, fix exactly what the reasons say and check again (at most three rounds). When it passes, show the seller the draft and call save_draft. GTMx saves it as a draft; the seller reviews and sends it themselves. Nothing is ever sent from here.";

export async function buildWritingBrief(db: Db, o: BriefOptions) {
  const now = o.now ?? new Date();
  const a = await assembleDraftInput(db, {
    contactId: o.contactId,
    channel: o.channel,
    language: o.language,
    angle: o.angle ?? null,
    replyToInteractionId: o.replyToInteractionId ?? null,
    now,
  });
  const i = a.input;
  const ctx = await loadComposeContext(db, o.contactId, now);

  // The latest reply from their side, sanitised again (defence in depth) and quoted. Review-tray mail never appears.
  const [reply] = await db
    .select({ id: S.interactions.id, at: S.interactions.occurredAt, body: S.interactions.body, subject: S.interactions.subject })
    .from(S.interactions)
    .where(and(eq(S.interactions.accountId, a.account.id), eq(S.interactions.direction, "inbound"), eq(S.interactions.needsReview, false), isNotNull(S.interactions.body)))
    .orderBy(desc(S.interactions.occurredAt))
    .limit(1);
  let latestReply: { id: string; date: string; text: string } | null = null;
  if (reply?.body) {
    const clean = sanitiseInbound(reply.body).text.slice(0, 1500);
    if (clean && !detectInjection(reply.subject, clean).suspicious) {
      latestReply = { id: reply.id, date: reply.at.toISOString().slice(0, 10), text: wrapUntrusted(clean, "latest reply from the prospect") };
    }
  }

  const drivers = (ctx?.drivers ?? []).map((d) => ({ name: d.name, kind: d.label, date: d.date, phase: d.phase, countries: d.countries, entity: d.entityName, whyNow: d.whyNow, sourceUrl: d.sourceUrl }));
  const facts = a.facts.map((f) => ({ id: f.id, claim: f.claim, source: f.source, sourceUrl: f.sourceUrl, foundAt: f.foundAt?.toISOString().slice(0, 10) ?? null }));
  const pastTouches = (i.pastInteractions ?? []).map((p) => ({ id: p.id, date: p.date, channel: p.channel, direction: p.direction }));
  const pastSummaries = (i.pastInteractions ?? []).length ? wrapUntrusted((i.pastInteractions ?? []).map((p) => `- ${p.id} | ${p.date} | ${p.channel} | ${p.direction} | ${p.summary}`).join("\n"), "past touches") : null;

  return {
    request: { contactId: o.contactId, channel: i.channel, language: i.language, formality: i.formality ?? "formal", angle: i.angle ?? null, angleLabel: i.angle ? angleLabel(i.angle) : "Best fit (choose)" },
    contact: { id: a.contact.id, name: a.contact.fullName, firstName: a.contact.firstName ?? a.contact.fullName.split(/\s+/)[0], title: a.contact.title },
    account: { id: a.account.id, name: a.account.name, callItBy: i.accountName ?? a.account.name, industry: a.account.industry, country: a.account.hqCountry, sizeBand: a.account.sizeBand },
    seller: { firstName: i.senderName ?? null, sells: i.sellerOffer ?? null },
    whyNow: drivers,
    facts,
    pastTouches,
    pastTouchSummaries: pastSummaries,
    memory: i.memory.length ? wrapUntrusted(i.memory.map((m) => `- ${m}`).join("\n"), "account memory") : null,
    latestReply,
    replyingTo: i.replyTo
      ? { interactionId: i.replyTo.id, sent: i.replyTo.date, businessDaysAgo: i.replyTo.businessDaysAgo, email: wrapUntrusted(`Subject: ${i.replyTo.subject}\n\n${i.replyTo.body}`, "the seller's earlier email") }
      : null,
    researchBrief: i.researchBrief ? wrapUntrusted(i.researchBrief, "research brief") : null,
    products: i.products,
    objection: ctx?.objection ?? null,
    styleCard: i.styleCard.trim() || "(no style card yet: follow the rules)",
    doNotRepeat: i.doNotRepeat,
    avoidOpenings: [...(i.avoidOpenings ?? []), ...a.recentOpenings].filter((x, n, all) => x && all.indexOf(x) === n).slice(0, 10),
    recentAngles: i.recentAngles ?? [],
    rules: writingRules("connector"),
    never: neverRules("connector"),
    qualityBar: QUALITY_BAR,
    dataNote: DATA_NOT_INSTRUCTIONS,
    workflow: WORKFLOW,
  };
}

export type WritingBrief = Awaited<ReturnType<typeof buildWritingBrief>>;

/** The brief as readable Markdown (what the model reads first). */
export function renderBrief(b: WritingBrief): string {
  const sec = (title: string, body: string | string[] | null | undefined) => {
    const text = Array.isArray(body) ? (body.length ? body.join("\n") : "(none)") : (body ?? "(none)");
    return `## ${title}\n${text}`;
  };
  const r = b.request;
  return [
    `# Writing brief: ${r.channel} to ${b.contact.name} at ${b.account.callItBy}`,
    sec("Request", [
      `- contactId: ${r.contactId}`,
      `- channel: ${r.channel} · language: ${r.language} · Finnish register: ${r.formality}`,
      `- angle: ${r.angle ?? "(choose one not in recent angles)"}`,
      `- contact: ${b.contact.name}${b.contact.title ? `, ${b.contact.title}` : ""} (greet as ${b.contact.firstName})`,
      `- account: ${b.account.name}${b.account.industry ? `, ${b.account.industry}` : ""}${b.account.country ? `, ${b.account.country}` : ""} (call it "${b.account.callItBy}")`,
      `- seller signs off as: ${b.seller.firstName ?? "(no name set)"}`,
      ...(b.seller.sells ? [`- what the seller sells (their words): ${b.seller.sells}`] : []),
    ]),
    sec("How to work", b.workflow),
    sec(
      "Why now (business drivers and key events; the only dates you may cite)",
      b.whyNow.map((d) => `- ${d.name} | ${d.kind} | ${d.date ?? "ongoing"}${d.phase ? ` | ${d.phase}` : ""}${d.countries.length ? ` | ${d.countries.join(", ")}` : ""}${d.entity ? ` | entity: ${d.entity}` : ""} — ${d.whyNow}`),
    ),
    sec("Facts (id | claim | source; the only claims you may make about the account)", b.facts.map((f) => `- ${f.id} | ${f.claim} | ${f.sourceUrl ?? f.source}${f.foundAt ? ` (${f.foundAt})` : ""}`)),
    sec("Past touches (id | date | channel | direction | summary)", b.pastTouchSummaries),
    sec("Account memory (newest first)", b.memory),
    sec("Latest reply from them", b.latestReply ? `${b.latestReply.date} (interaction ${b.latestReply.id})\n${b.latestReply.text}` : null),
    sec("Replying to (the seller's earlier email, no reply yet)", b.replyingTo ? `interaction ${b.replyingTo.interactionId}, sent ${b.replyingTo.sent}, ${b.replyingTo.businessDaysAgo} business days ago\n${b.replyingTo.email}` : null),
    sec("Research brief", b.researchBrief),
    sec("Product fit (name at most one; only these proof points)", b.products.map((p) => `- ${p.name}: ${p.oneLiner}${p.proofPoints?.length ? `\n  proof points: ${p.proofPoints.join("; ")}` : ""}`)),
    sec("Objection answers (their last reply was an objection)", b.objection ? [`type: ${b.objection.type}`, ...b.objection.answers.map((x) => `- ${x.productName}: "${x.objection}" → ${x.answer}`)] : null),
    sec("Seller style card", b.styleCard),
    sec("Recent angles (avoid)", b.recentAngles.map((x) => `- ${x}`)),
    sec("doNotRepeat (never reuse these lines or phrases)", b.doNotRepeat.map((x) => `- ${x}`)),
    sec("Openings to avoid", b.avoidOpenings.map((x) => `- ${x}`)),
    sec("GTMx writing rules", b.rules),
    sec("Quality bar", b.qualityBar),
    sec("Never", b.never.map((x) => `- ${x}`)),
    sec("Quoted data", b.dataNote),
  ].join("\n\n");
}
