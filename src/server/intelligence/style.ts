import { and, desc, eq, isNotNull } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { getAi, type Ai } from "../integrations/ai";

/**
 * Style-card learning. The deterministic heuristic always runs (it is the stub
 * mode's whole card, and the facts the model must not contradict in anthropic
 * mode); in anthropic mode Sonnet 5.5 rewrites it into a richer card via getAi.
 */

export type StyleEmail = { subject: string; body: string };
export type Count = { text: string; count: number };
export type StyleStats = {
  sampleSize: number;
  medianWords: number;
  avgWords: number;
  avgSentenceWords: number;
  questionsPerEmail: number;
  exclamationRate: number;
  greetings: Count[];
  signOffs: Count[];
  formality: "formal" | "informal" | "mixed" | "unknown";
  /** Finnish register seen in Finnish mail. */
  finnishRegister: "te" | "sina" | "mixed" | "unknown";
  languages: { en: number; fi: number };
  overusedPhrases: Count[];
};

const GREETING_RE = /^(hi|hello|hey|dear|good (?:morning|afternoon)|hei|moi|moikka|terve|hyvä|arvoisa)\b/i;
const SIGNOFFS = [
  "ystävällisin terveisin",
  "parhain terveisin",
  "terveisin",
  "t.",
  "kiitos",
  "kind regards",
  "best regards",
  "warm regards",
  "regards",
  "many thanks",
  "thanks",
  "thank you",
  "best wishes",
  "best",
  "cheers",
  "br",
];
const FI_HINT = /\b(ja|että|on|olisi|teille|sinulle|kiitos|terveisin|hei|voisimme|sopisiko|yritys|meillä|teillä)\b/i;
export const TE_RE = /(?<![\p{L}])(te|teille|teidän|teitä|teillä|teiltä|olisitteko|voisitteko|haluaisitteko|sopisiko teille|teidät)(?![\p{L}])/giu;
export const SINA_RE = /(?<![\p{L}])(sinä|sinulle|sinun|sinua|sinulla|sulle|sulla|sun|voisitko|olisitko|haluaisitko|sopisiko sulle|sopisiko sinulle)(?![\p{L}])/giu;
const STOP = new Set(
  "the a an and or to of in on for with at by from is are be it this that we you i our your me my as if so but not do can will would could let us hope ja on että se ei olisi voisi mutta myös tai kun jos niin".split(" "),
);

const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w));
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
const round1 = (n: number) => Math.round(n * 10) / 10;

function tally(xs: string[], top = 3): Count[] {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, top).map(([text, count]) => ({ text, count }));
}

function lines(body: string) {
  return body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

/** "Hi Mikko," -> "Hi [name],"; keeps the habit, drops the person. */
export function greetingOf(body: string): string | null {
  const first = lines(body)[0];
  if (!first || words(first).length > 5 || !GREETING_RE.test(first)) return null;
  const m = first.match(GREETING_RE)!;
  const rest = first.slice(m[0].length).trim();
  const punct = /[,!:.]$/.test(first) ? first.slice(-1) : "";
  const hasName = rest.replace(/[,!:.]$/, "").trim().length > 0 && !/^(all|team|there|kaikki)\b/i.test(rest);
  return `${m[0][0].toUpperCase()}${m[0].slice(1)}${hasName ? " [name]" : rest ? ` ${rest.replace(/[,!:.]$/, "")}` : ""}${punct}`;
}

export function signOffOf(body: string): string | null {
  const tail = lines(body).slice(-4);
  for (const l of tail) {
    const low = l.toLowerCase().replace(/[,.!]+$/, "");
    const hit = SIGNOFFS.find((s) => low === s.replace(/\.$/, "") || low.startsWith(`${s.replace(/\.$/, "")} `) && low.length <= s.length + 2);
    if (hit) return l.replace(/[,.!]+$/, "");
  }
  return null;
}

/** Body without greeting and sign-off/signature lines, for length and phrase stats. */
function core(body: string): string {
  const ls = lines(body);
  if (ls.length && greetingOf(body)) ls.shift();
  const idx = ls.findIndex((l, i) => i >= ls.length - 4 && signOffOf(l) !== null);
  return (idx >= 0 ? ls.slice(0, idx) : ls).join(" ");
}

export function computeStyleStats(emails: StyleEmail[]): StyleStats {
  const bodies = emails.map((e) => e.body).filter((b) => b.trim());
  const cores = bodies.map(core);
  const wc = cores.map((c) => words(c).length);
  const sentences = cores.flatMap((c) => c.split(/(?<=[.!?])\s+/).filter((s) => words(s).length > 0));
  const sentWords = sentences.map((s) => words(s).length);
  const fiBodies = bodies.filter((b) => FI_HINT.test(b) && (b.match(/[äö]/g)?.length ?? 0) >= 2);
  const greetings = bodies.map(greetingOf).filter((g): g is string => !!g);
  const signOffs = bodies.map(signOffOf).filter((g): g is string => !!g);

  // Formality: score cues per email.
  let formal = 0;
  let informal = 0;
  for (const b of bodies) {
    const low = b.toLowerCase();
    if (/\bdear\b|kind regards|best regards|yours sincerely|ystävällisin terveisin|arvoisa/.test(low)) formal++;
    if (/^(hey|moi|moikka|terve)\b/m.test(low) || /\bcheers\b|\bthanks!|\b(i'm|we're|don't|can't|let's|it's)\b/.test(low)) informal++;
  }
  const formality: StyleStats["formality"] = !bodies.length ? "unknown" : formal && informal ? (formal > informal * 2 ? "formal" : informal > formal * 2 ? "informal" : "mixed") : formal ? "formal" : informal ? "informal" : "unknown";

  let te = 0;
  let sina = 0;
  for (const b of fiBodies) {
    te += b.match(TE_RE)?.length ?? 0;
    sina += b.match(SINA_RE)?.length ?? 0;
  }
  const finnishRegister: StyleStats["finnishRegister"] = !te && !sina ? "unknown" : te && sina ? (te > sina * 2 ? "te" : sina > te * 2 ? "sina" : "mixed") : te ? "te" : "sina";

  // Overused phrases: 3-word sequences that recur across at least 40% of emails (min 3).
  const perEmail = cores.map((c) => {
    const w = words(c.toLowerCase().replace(/[^\p{L}\d\s'-]/gu, " "));
    const grams = new Set<string>();
    for (let i = 0; i + 3 <= w.length; i++) {
      const g = w.slice(i, i + 3);
      if (g.filter((x) => STOP.has(x)).length >= 2) continue;
      grams.add(g.join(" "));
    }
    return grams;
  });
  const df = new Map<string, number>();
  for (const s of perEmail) for (const g of s) df.set(g, (df.get(g) ?? 0) + 1);
  const minDf = Math.max(3, Math.ceil(bodies.length * 0.4));
  const overusedPhrases = [...df.entries()]
    .filter(([, n]) => n >= minDf)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([text, count]) => ({ text, count }));

  const questions = bodies.reduce((n, b) => n + (core(b).match(/\?/g)?.length ?? 0), 0);
  return {
    sampleSize: bodies.length,
    medianWords: median(wc),
    avgWords: wc.length ? Math.round(wc.reduce((a, b) => a + b, 0) / wc.length) : 0,
    avgSentenceWords: sentWords.length ? round1(sentWords.reduce((a, b) => a + b, 0) / sentWords.length) : 0,
    questionsPerEmail: bodies.length ? round1(questions / bodies.length) : 0,
    exclamationRate: bodies.length ? round1(bodies.filter((b) => core(b).includes("!")).length / bodies.length) : 0,
    greetings: tally(greetings),
    signOffs: tally(signOffs),
    formality,
    finnishRegister,
    languages: { en: bodies.length - fiBodies.length, fi: fiBodies.length },
    overusedPhrases,
  };
}

/** Deterministic card text from the stats. Stub mode uses this as the whole card. */
export function renderStyleCard(s: StyleStats): string {
  if (!s.sampleSize) return "- No sent mail yet: write short, plain, specific emails (60-100 words), point first.";
  const out: string[] = [];
  out.push(`- Length: typically ${s.medianWords} words (median of ${s.sampleSize} sent emails); sentences average ${s.avgSentenceWords} words.`);
  if (s.greetings.length) out.push(`- Greeting: ${s.greetings.map((g) => `"${g.text}"`).join(", ")}.`);
  if (s.signOffs.length) out.push(`- Sign-off: ${s.signOffs.map((g) => `"${g.text}"`).join(", ")}.`);
  if (s.formality !== "unknown") out.push(`- Register in English: ${s.formality}.`);
  if (s.languages.fi) out.push(`- Finnish: ${s.languages.fi} of ${s.sampleSize} emails; ${s.finnishRegister === "sina" ? "uses sinä" : s.finnishRegister === "te" ? "uses te (formal)" : s.finnishRegister === "mixed" ? "mixes te and sinä: default to te" : "register unclear: default to te"}.`);
  out.push(`- Questions per email: ${s.questionsPerEmail}${s.questionsPerEmail <= 1 ? " (one ask, at the end)" : ""}.`);
  out.push(s.exclamationRate > 0.2 ? "- Uses exclamation marks occasionally." : "- Avoids exclamation marks.");
  if (s.overusedPhrases.length) out.push(`- Overused, vary these: ${s.overusedPhrases.map((p) => `"${p.text}"`).join(", ")}.`);
  if (s.sampleSize < 5) out.push(`- Low sample (${s.sampleSize} emails): treat this card as provisional.`);
  return out.join("\n");
}

export type StyleCardResult = { card: string; stats: StyleStats; source: "model" | "heuristic"; sampleSize: number; stored: boolean };

/**
 * Build or refresh the voice_profiles style card from the user's sent mail
 * (outbound email interactions, newest first). Stores card, stats and time on
 * the single voice profile row (creating it for the `isMe` teammate if needed).
 */
export async function updateStyleCard(db: Db, opts: { ai?: Ai; limit?: number; now?: Date } = {}): Promise<StyleCardResult> {
  const rows = await db
    .select({ subject: S.interactions.subject, body: S.interactions.body, language: S.interactions.language })
    .from(S.interactions)
    .where(and(eq(S.interactions.channel, "email"), eq(S.interactions.direction, "outbound"), isNotNull(S.interactions.body)))
    .orderBy(desc(S.interactions.occurredAt))
    .limit(opts.limit ?? 40);
  const emails = rows.map((r) => ({ subject: r.subject ?? "", body: r.body ?? "", language: r.language }));
  const stats = computeStyleStats(emails);

  const [profile] = await db.select().from(S.voiceProfiles).limit(1);
  let card = renderStyleCard(stats);
  let source: StyleCardResult["source"] = "heuristic";
  if (emails.length >= 3) {
    const ai = opts.ai ?? getAi(db);
    const out = await ai.styleCard({ emails: emails.slice(0, 25), stats, currentCard: profile?.styleCard ?? null }).catch((err) => {
      console.warn(`Style card model call failed (${(err as Error).name}); using the heuristic card.`);
      return null;
    });
    if (out?.card) {
      card = out.card;
      source = "model";
    }
  }

  const values = { styleCard: card, styleStats: stats as unknown as Record<string, unknown>, styleCardUpdatedAt: opts.now ?? new Date() };
  let stored = false;
  if (profile) {
    await db.update(S.voiceProfiles).set(values).where(eq(S.voiceProfiles.id, profile.id));
    stored = true;
  } else {
    const [me] = await db.select({ id: S.teammates.id }).from(S.teammates).where(eq(S.teammates.isMe, true)).limit(1);
    if (me) {
      await db.insert(S.voiceProfiles).values({ teammateId: me.id, ...values });
      stored = true;
    }
  }
  return { card, stats, source, sampleSize: stats.sampleSize, stored };
}
