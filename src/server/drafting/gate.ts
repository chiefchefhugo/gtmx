/**
 * Drafting quality gate. Pure functions, no I/O, so they are cheap to test and
 * can run on every save as well as after every generation.
 *
 * Three checks:
 *  - unique:   the opening must not echo a recent sent opening (word 3-shingle Jaccard).
 *  - grounded: an account-specific fact must appear in the first two sentences.
 *  - clean:    no banned clichés (built-in EN/FI list plus the voice profile's banned phrases).
 */
import type { DraftQuality } from "../db/schema";
import { COUNTRY_NAMES, DEFAULT_SIMILARITY_THRESHOLD, countWords } from "./constants";

// ---------- text helpers ----------

const STUB_MARK = /\[STUB[^\]]*\]/g;
const GREETING = /^(hi|hello|hey|dear|good (morning|afternoon)|hei|moi|terve|hyvä|arvoisa)\b[^\n]{0,60}$/i;
const SIGNOFF = /^(best|kind regards|regards|thanks|thank you|cheers|ystävällisin terveisin|terveisin|kiitos|parhain terveisin)\b/i;

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\p{L}\p{N}'\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokens(s: string): string[] {
  const n = normalize(s);
  return n ? n.split(" ") : [];
}

/** Body without greeting line, sign-off block and stub marker. */
export function coreText(body: string): string {
  const lines = body.replace(STUB_MARK, "").split(/\r?\n/);
  let start = 0;
  while (start < lines.length && !lines[start].trim()) start++;
  if (start < lines.length && GREETING.test(lines[start].trim())) start++;
  let end = lines.length;
  for (let i = start; i < lines.length; i++) {
    if (SIGNOFF.test(lines[i].trim())) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join("\n").trim();
}

/** Sentences of the core text. Bullets and line breaks also end a sentence (call scripts). */
export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter((s) => /[\p{L}]/u.test(s));
}

/** The first two sentences after the greeting: what the reader sees in the preview pane. */
export function opening(body: string, n = 2): string {
  return sentences(coreText(body)).slice(0, n).join(" ");
}

export function shingles(text: string, k = 3): Set<string> {
  const t = tokens(text);
  const out = new Set<string>();
  if (t.length === 0) return out;
  if (t.length < k) {
    out.add(t.join(" "));
    return out;
  }
  for (let i = 0; i + k <= t.length; i++) out.add(t.slice(i, i + k).join(" "));
  return out;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Highest similarity of `text` against any of `others`, with the index of the closest. */
export function maxSimilarity(text: string, others: string[], k = 3): { score: number; index: number } {
  const a = shingles(text, k);
  let best = { score: 0, index: -1 };
  others.forEach((o, i) => {
    const s = jaccard(a, shingles(o, k));
    if (s > best.score) best = { score: s, index: i };
  });
  return best;
}

// ---------- clichés ----------

export const CLICHES: string[] = [
  // English
  "I hope this finds you well",
  "hope this email finds you well",
  "hope this message finds you well",
  "I hope you are well",
  "I hope you're doing well",
  "just checking in",
  "checking in",
  "touching base",
  "touch base",
  "circle back",
  "I wanted to reach out",
  "just following up",
  "just wanted to follow up",
  "per my last email",
  "bumping this",
  "quick call to pick your brain",
  "synergies",
  // Finnish
  "toivottavasti voit hyvin",
  "toivottavasti tämä viesti tavoittaa sinut hyvin",
  "toivottavasti viestini tavoittaa",
  "halusin vain tarkistaa",
  "halusin vain kysellä",
  "kunhan kyselen",
  "ihan vain muistuttelen",
  "nostan tämän vielä esiin",
  "halusin ottaa yhteyttä",
  "palaan vielä asiaan",
];

/** Banned phrases present in the text, matched on normalised words (case, punctuation and quotes ignored). */
export function findCliches(text: string, extra: string[] = []): string[] {
  const hay = ` ${normalize(text.replace(STUB_MARK, ""))} `;
  const seen = new Set<string>();
  const found: string[] = [];
  for (const phrase of [...CLICHES, ...extra]) {
    const needle = normalize(phrase);
    if (!needle || seen.has(needle)) continue;
    seen.add(needle);
    if (hay.includes(` ${needle} `)) found.push(phrase);
  }
  // "checking in" is covered by "just checking in"; report the longest match only.
  return found.filter((f) => !found.some((g) => g !== f && normalize(g).includes(normalize(f))));
}

// ---------- grounding ----------

const STOP = new Set(
  (
    "the a an and or of in on at to for from with by is are was were be been has have had its it this that these those our your their " +
    "we you they he she i as into about per than then there where which who what when will would can could should may might also " +
    "according latest earlier year years months next more most other such very just only all any each some many much " +
    "ja tai on ei se ne että kun jos niin myös sekä olla ovat oli joka jotka mitä tämä tuo siellä täällä teillä meillä"
  ).split(" "),
);

/** Content words of a fact: lower-case, length >= 4, not stopwords. */
export function contentWords(s: string): string[] {
  return [...new Set(tokens(s).filter((w) => (w.length >= 4 || /\d/.test(w)) && !STOP.has(w)))];
}

/**
 * Language-independent anchors of a fact: numbers, product/ERP names, country
 * names in English and Finnish stems (Finnish inflects: "Saksassa" starts with "saksa").
 */
export function factAnchors(claim: string): string[] {
  const out = new Set<string>();
  for (const m of claim.matchAll(/\b\d{2,}(?:[.,]\d+)?\b/g)) out.add(m[0].replace(",", "."));
  for (const m of claim.matchAll(/\b([A-Z]{2})\b/g)) {
    const c = COUNTRY_NAMES[m[1]];
    if (c) {
      out.add(normalize(c.en).replace(/^the /, ""));
      out.add(normalize(c.fi));
    }
  }
  for (const [, c] of Object.entries(COUNTRY_NAMES)) {
    if (new RegExp(`\\b${c.en.replace(/^the /, "")}\\b`, "i").test(claim)) {
      out.add(normalize(c.en).replace(/^the /, ""));
      out.add(normalize(c.fi));
    }
  }
  // Brand-like tokens: capitalised words or words with digits/slashes not at sentence start (SAP, S/4HANA, Dynamics, KSeF).
  const words = claim.split(/\s+/);
  words.forEach((w, i) => {
    const clean = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}/]+$/gu, "");
    if (i > 0 && /^[A-Z][\p{L}\d/]{2,}$/u.test(clean) && !STOP.has(clean.toLowerCase())) out.add(clean.toLowerCase());
  });
  return [...new Set([...out].map(normalize))].filter((a) => a.length >= 2);
}

/** Does the text mention this fact? Either enough shared content words, or one distinctive anchor. */
export function mentionsFact(text: string, claim: string): boolean {
  const t = tokens(text);
  const set = new Set(t);
  const words = contentWords(claim);
  const shared = words.filter((w) => set.has(w)).length;
  if (words.length && shared >= Math.min(3, Math.ceil(words.length * 0.4))) return true;
  const joined = ` ${t.join(" ")} `;
  return factAnchors(claim).some((a) => (a.includes(" ") || /\d/.test(a) ? joined.includes(` ${a} `) : t.some((w) => w.startsWith(a))));
}

/** Ids of the facts that appear in the first two sentences. */
export function groundedFacts(body: string, facts: { id: string; claim: string }[]): string[] {
  const open = opening(body, 2);
  return facts.filter((f) => mentionsFact(open, f.claim)).map((f) => f.id);
}

// ---------- the gate ----------

export type GateOptions = {
  facts: { id: string; claim: string }[];
  /** Openings (or bodies) of recent sent messages, newest first. */
  recentOpenings: string[];
  bannedPhrases?: string[];
  threshold?: number;
};

export function similarityThreshold(): number {
  const v = Number(process.env.GTMX_DRAFT_SIMILARITY);
  return Number.isFinite(v) && v > 0 && v <= 1 ? v : DEFAULT_SIMILARITY_THRESHOLD;
}

export function evaluateDraft(body: string, opts: GateOptions): DraftQuality & { closestOpening?: string } {
  const threshold = opts.threshold ?? similarityThreshold();
  const open = opening(body, 2);
  const others = opts.recentOpenings.map((o) => opening(o, 2) || o);
  const sim = maxSimilarity(open, others);
  const unique = sim.score < threshold;
  const grounded = opts.facts.length > 0 && groundedFacts(body, opts.facts).length > 0;
  const cliches = findCliches(body, opts.bannedPhrases ?? []);
  const reasons: string[] = [];
  if (!unique) reasons.push(`Opening is ${Math.round(sim.score * 100)}% similar to one you already sent`);
  if (!grounded) reasons.push("No account-specific fact in the first two sentences");
  if (cliches.length) reasons.push(`Cliché: ${cliches.map((c) => `"${c}"`).join(", ")}`);
  return {
    unique,
    similarity: Math.round(sim.score * 1000) / 1000,
    grounded,
    clean: cliches.length === 0,
    cliches,
    words: countWords(body),
    retried: false,
    reasons,
    closestOpening: sim.index >= 0 && !unique ? others[sim.index] : undefined,
  };
}

export const passes = (q: Pick<DraftQuality, "unique" | "grounded" | "clean">) => q.unique && q.grounded && q.clean;
export const failures = (q: Pick<DraftQuality, "unique" | "grounded" | "clean">) => Number(!q.unique) + Number(!q.grounded) + Number(!q.clean);
