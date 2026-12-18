/**
 * GTMx's writing rules: the single source of truth for how outreach is written.
 *
 * Two readers render the same rules:
 *  - the in-app drafter (DRAFT_SYSTEM in prompts.ts, structured JSON output, "json" mode), and
 *  - the Claude connector's writing brief (src/server/mcp/brief.ts, "connector" mode), where the
 *    user's own Claude writes the message and GTMx checks and saves it.
 *
 * A rule has a shared text plus optional mode-specific additions, so the JSON field names
 * (factIds, angleUsed, ...) only appear where a JSON object is produced.
 */
import { CLICHES as GATE_CLICHES, normalize } from "../../drafting/gate";

export const LINKEDIN_MAX = 300;

/** Phrases that mark mass outreach. The drafter must never use them; checkDraft enforces it. */
export const CLICHES = [
  "i hope this email finds you well",
  "i hope this finds you well",
  "hope you are well",
  "i wanted to reach out",
  "just reaching out",
  "just following up",
  "just checking in",
  "touching base",
  "circle back",
  "quick question",
  "game-changer",
  "game changer",
  "synergy",
  "leverage",
  "revolutionize",
  "cutting-edge",
  "best-in-class",
  "world-class",
  "seamless",
  "i'd love to",
  "pick your brain",
  "toivottavasti voit hyvin",
  "halusin vain",
  "pikainen kysymys",
];

/** Every banned phrase GTMx knows (drafter list plus the quality gate's EN/FI list), deduplicated. */
export function allBannedPhrases(extra: string[] = []): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of [...CLICHES, ...GATE_CLICHES, ...extra]) {
    const k = normalize(p);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(p.trim());
  }
  return out;
}

export type RuleMode = "json" | "connector";

type Rule = { shared: string; json?: string; connector?: string };

/** Numbered rules. Order matters: DRAFT_SYSTEM's numbering is part of the cached prompt. */
const RULES: Rule[] = [
  {
    shared: "Bottom line up front. The first two sentences must contain one account-specific fact from the facts list",
    json: " (cite its id in factIds). No warm-up, no \"I'm writing to\".",
    connector: " (a fact from the brief's facts, by its id). No warm-up, no \"I'm writing to\".",
  },
  {
    shared:
      "Structure (email): the point, then 2-4 short reasons, each with a number where the facts allow (a deadline, a count of subsidiaries, a percentage, a date), then a one-line close with a concrete ask (use a slot if given).",
  },
  {
    shared:
      "Angle: if a requested angle is given, write to it. Otherwise choose one different from every recent angle. Angle ids: driver (why now: a business driver or key event), peer_proof (what similar companies did), ap_pain (manual invoice work), erp (an ERP change), follow_up (build on the last touch).",
    json: " Set angleUsed to the id; if none fits, a 2-4 word name.",
    connector: " Pass the angle id to save_draft; if none fits, a 2-4 word name.",
  },
  {
    shared:
      "Never repeat any line or distinctive phrase in doNotRepeat, never reuse the opener or call-to-action of a past message in memory, and never open the way any line in \"Openings to avoid\" opens (different first words, different first fact).",
  },
  {
    shared:
      "Follow-ups refer to the previous message in one clause at most, then add something new. When \"Replying to\" is given (no reply yet): keep it to 40-90 words, mention the earlier email naturally (its topic, not \"just following up\"), add exactly one new piece of value (a business driver update or one product proof point), never reuse its opening line or subject wording beyond \"Re:\"",
    json: ", and cite its interaction id in pastInteractionsReferenced. The subject may be \"Re: \" plus the original subject.",
    connector: ". The subject may be \"Re: \" plus the original subject.",
  },
  {
    shared:
      "Language: write in the requested language. Finnish must be written natively, as a Finnish professional would write it, never translated English: natural word order, Finnish business idiom, correct cases. Use the formal register (te, Teille, Teidän) unless formality is \"informal\" or memory shows the contact writes with sinä. Finnish greeting \"Hei [first name],\" and a short sign-off (\"Ystävällisin terveisin\" in formal mail).",
  },
  {
    shared: `Length: email body 50-120 words, subject 2-6 words, plain and specific (no clickbait, no "Re:" unless it is a real reply). LinkedIn note: at most ${LINKEDIN_MAX} characters including spaces, no subject (empty string), no links. Call: subject is empty; body is a bullet talk track (lines starting with "- "): opener with the fact, 2-3 discovery questions, one proof point, the ask, and a one-line answer to the most likely objection.`,
  },
  { shared: "Follow the style card for greeting, sign-off, sentence length and tone, unless it conflicts with these rules." },
  {
    shared: "",
    json: 'If the facts are too thin to write an account-specific first two sentences (no usable fact, or only generic facts like industry), return status "needs_research" and list in missing what would make the message specific (for example "subsidiary countries", "ERP system", "recent news"). In that case subject and body are empty strings.',
    connector:
      'If the facts are too thin to write an account-specific first two sentences (no usable fact, or only generic facts like industry), do not write a generic message: tell the seller what would make it specific (for example "subsidiary countries", "ERP system", "recent news") and stop.',
  },
  {
    shared: "",
    json: "noteForSeller: one line for the seller: what you assumed, or what to verify before sending. Empty string if nothing.",
    connector: "After the draft, give the seller one line: what you assumed, or what to verify before sending.",
  },
  {
    shared: "",
    json: "pastInteractionsReferenced: the ids of the past interactions you built on; empty if none. Only ids from the past interactions list.",
  },
  {
    shared:
      "Drivers: cite a date or deadline only from the business drivers list, with its date (and country when given), and say which entity it concerns when given. An ongoing driver has no date: do not invent one.",
  },
  { shared: "Products: name at most one product, and use only its listed proof points as proof; never invent customer results." },
  { shared: "Sign off with the seller's first name when given (email and LinkedIn)." },
  {
    shared: "",
    json: "If a previous attempt was rejected, fix exactly what the rejection says and write a fresh opening. A variation above 0 means the seller asked for another version: change the opening, the order of the reasons and the close, not only a few words.",
    connector:
      "If check_draft fails, fix exactly what its reasons say and write a fresh opening; when the seller asks for another version, change the opening, the order of the reasons and the close, not only a few words.",
  },
];

/** The numbered rules for one mode, as lines "1. ...". */
export function writingRules(mode: RuleMode): string[] {
  return RULES.map((r) => (r.shared + (r[mode] ?? "")).trim())
    .filter(Boolean)
    .map((t, i) => `${i + 1}. ${t}`);
}

export const QUALITY_BAR =
  "A busy finance or IT director should understand why this is relevant to their company in five seconds, and should not be able to tell it apart from a message the seller typed personally.";

/** The never-list. Clichés are listed in full so the writer can avoid them verbatim. */
export function neverRules(mode: RuleMode): string[] {
  const list = mode === "json" ? CLICHES : allBannedPhrases();
  return [
    "Never invent facts, numbers, customers, names or quotes not in the inputs.",
    `Never use clichés or filler, including: ${list.map((c) => `"${c}"`).join(", ")}.`,
    "Never use exclamation marks, emoji, or more than one question in an email.",
    "Never mention LinkedIn activity, that you are an AI, or that the message was drafted.",
    mode === "json" ? "Never output anything except the JSON object." : "Never send anything: GTMx saves a draft and the seller sends it themselves.",
  ];
}
