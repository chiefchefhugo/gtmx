/**
 * The simulated writer. Deterministic: the same input (and variation) gives the same text, and every
 * regenerate (variation + 1) gives a different but equally good version. It follows the GTMx writing
 * rules: an account fact in the first two sentences, the point first, two or three short reasons with a
 * number, a one-line close with a concrete ask. English and Finnish are written separately, never
 * translated word by word, and a Finnish draft never contains English fragments: whatever has no Finnish
 * form (a fact, a proof point, a driver) is left out or the sentence is rebuilt around what is known.
 */
import type { DraftInput, DraftOutput } from "../types";
import { mentionsFact } from "../../../drafting/gate";
import { LINKEDIN_MAX } from "../writing-rules";
import { factAngles, renderFact } from "./facts";
import { driverFi, productFi, triggerEn, triggerFi } from "./glossary";
import { findMonth, findPlace, longDate as placesLongDate, MONTH_NAMES_EN } from "./places";

/** Finnish dates are numeric (1.1.2027): an ordinal dot plus a space would look like a sentence end. */
function longDate(iso: string, fi: boolean): string {
  if (!fi) return placesLongDate(iso, false);
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}`;
}
import { rng, type Rng } from "./rng";

type Fact = DraftInput["facts"][number];
type Driver = NonNullable<DraftInput["drivers"]>[number];
type Lead = { text: string; factId: string | null; angles: string[] };
type Reason = { text: string; weight: number };

const stripDot = (s: string) => s.replace(/[.\s]+$/, "");
const lowerFirst = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);
const upperFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const sentence = (s: string) => `${stripDot(s)}.`;
const words6 = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).slice(0, 6).join(" ");
const DAY = 86_400_000;

const ANGLES = ["driver", "peer_proof", "ap_pain", "erp", "follow_up", "objection"] as const;
type Angle = (typeof ANGLES)[number];

// ---------- phrase banks ----------
const POINT: Record<Angle, { en: string[]; fi: string[] }> = {
  driver: {
    en: ["A change like this rewards an early start, which is why I am writing now.", "Preparing now costs far less than preparing in a hurry.", "The timeline leaves little slack, so the first step is worth taking now."],
    fi: ["Tällaiseen muutokseen kannattaa varautua hyvissä ajoin, ja siksi otan yhteyttä nyt.", "Varautuminen nyt tulee selvästi edullisemmaksi kuin kiireessä tehty valmistelu.", "Aikataulussa on vähän varaa, joten ensimmäinen askel kannattaa ottaa nyt."],
  },
  peer_proof: {
    en: ["I would like to show you what similar groups did first.", "Companies in a similar position have started with one small step.", "There is a pattern in how comparable groups approach this, and it is worth a short look."],
    fi: ["Haluaisin näyttää, mistä vastaavat konsernit ovat aloittaneet.", "Vastaavassa tilanteessa olevat yhtiöt ovat usein aloittaneet yhdestä pienestä askeleesta.", "Vertailukelpoiset konsernit etenevät usein samalla tavalla, ja siihen kannattaa tutustua lyhyesti."],
  },
  ap_pain: {
    en: ["Manual invoice handling is usually the first thing worth fixing.", "Most finance teams still key and match part of their invoices by hand.", "This is where structured e-invoices remove the most effort."],
    fi: ["Laskujen käsityö on yleensä ensimmäinen asia, joka kannattaa korjata.", "Useimmissa talousosastoissa osa laskuista kirjataan ja täsmäytetään yhä käsin.", "Juuri tässä rakenteiset verkkolaskut poistavat eniten työtä."],
  },
  erp: {
    en: ["A system change is the cheapest moment to fix the invoice flows around it.", "Settling the invoice approach before go-live saves a second project later.", "ERP projects tend to expose gaps in invoice processes, so it pays to look early."],
    fi: ["Järjestelmämuutos on edullisin hetki korjata myös laskuvirrat sen ympärillä.", "Laskutapa kannattaa ratkaista ennen käyttöönottoa, jolloin vältytään toiselta projektilta.", "ERP-hankkeet paljastavat usein aukkoja laskuprosesseissa, joten asiaa kannattaa katsoa ajoissa."],
  },
  follow_up: {
    en: ["I would like to add one point that is new since then.", "One new point, so this is worth your time.", "Here is one thing that has changed since my last note."],
    fi: ["Haluaisin lisätä yhden uuden näkökulman.", "Yksi uusi asia, jotta tämä on lukemisen arvoinen.", "Tässä yksi asia, joka on muuttunut edellisen viestini jälkeen."],
  },
  objection: {
    en: ["That is fair, and I would not ask you to replace what already works.", "Understood. The useful question is where the current setup stops.", "Fair point. Many teams start from the same place."],
    fi: ["Ymmärrän, enkä pyydä teitä korvaamaan sitä, mikä jo toimii.", "Selvä. Hyödyllinen kysymys on, mihin nykyinen ratkaisu loppuu.", "Perusteltu kanta. Moni tiimi lähtee liikkeelle samasta tilanteesta."],
  },
};

const QUESTIONS: Record<Angle, { en: string[]; fi: string[] }> = {
  driver: { en: ["How far along is the preparation today?", "Who owns this on your side?", "Which systems does the change touch?"], fi: ["Miten pitkällä valmistautuminen on tällä hetkellä?", "Kuka vastaa asiasta teillä?", "Mitä järjestelmiä muutos koskee?"] },
  peer_proof: { en: ["How are invoices sent and received today?", "What works well today, and what does not?", "How many entities or countries are involved?"], fi: ["Miten laskut lähetetään ja vastaanotetaan nyt?", "Mikä nykyisessä toimii hyvin ja mikä ei?", "Montako yksikköä tai maata on mukana?"] },
  ap_pain: { en: ["How much of the invoice flow is still keyed by hand?", "Where do exceptions arise most often?", "Who tracks the processing time?"], fi: ["Kuinka suuri osa laskuista käsitellään yhä käsin?", "Missä vaiheessa poikkeamat syntyvät useimmin?", "Kuka seuraa käsittelyaikaa?"] },
  erp: { en: ["Where does the ERP project stand?", "Is invoice handling inside the project scope?", "Who decides on the supporting tools?"], fi: ["Missä vaiheessa ERP-hanke on?", "Kuuluuko laskujen käsittely hankkeen laajuuteen?", "Kuka päättää tukevista ratkaisuista?"] },
  follow_up: { en: ["What has changed since we last spoke?", "What would stop this from moving forward?", "Who else takes part in the decision?"], fi: ["Mikä on muuttunut edellisen keskustelumme jälkeen?", "Mikä estäisi etenemisen?", "Kuka muu osallistuu päätökseen?"] },
  objection: { en: ["Which countries or entities does it cover today?", "What happens in the ones it does not cover?", "Who would need to be involved to compare the two?"], fi: ["Mitä maita tai yksiköitä nykyinen ratkaisu kattaa?", "Mitä tapahtuu niissä, joita se ei kata?", "Ketä pitäisi saada mukaan vertailuun?"] },
};

const OBJECTION_LINE = {
  en: "If they say they already have a solution: ask where it stops, and offer a comparison, not a replacement.",
  fi: "Jos vastaus on, että ratkaisu on jo olemassa: kysy, mihin se loppuu, ja tarjoa vertailua, ei korvaamista.",
};

const FILLER = { en: "20 minutes is enough to walk through the options.", fi: "20 minuuttia riittää vaihtoehtojen läpikäyntiin." };

const SLOT_DAYS: Record<string, string> = { mon: "ma", tue: "ti", wed: "ke", thu: "to", fri: "pe", monday: "maanantaina", tuesday: "tiistaina", wednesday: "keskiviikkona", thursday: "torstaina", friday: "perjantaina" };

// ---------- style card ----------
type Style = { signOffEn: string | null; signOffFi: string | null; maxWords: number | null };
export function readStyle(card: string): Style {
  const en = card.match(/\b(Kind regards|Best regards|Warm regards|Many thanks|Cheers|Best)\b/);
  const fi = card.match(/\b(Ystävällisin terveisin|Parhain terveisin|Terveisin)\b/);
  const cap = card.match(/(?:under|max(?:imum)?|within|below)\s+(\d{2,3})\s+words/i);
  return { signOffEn: en?.[1] ?? null, signOffFi: fi?.[1] ?? null, maxWords: cap ? Math.max(50, Math.min(150, Number(cap[1]))) : null };
}

// ---------- helpers on the input ----------
const looksFinnish = (s: string) => /[äö]|\b(oy|oyj|verkkolasku|velvoite|vs|ja|on|ei)\b/i.test(s);

function monthsFrom(text: string): { en: string; ine: string } | null {
  const re = new RegExp(`\\b(${MONTH_NAMES_EN.join("|")})\\b`, "i");
  const m = re.exec(text);
  const fin = findMonth(m?.[1] ?? "");
  if (fin) return { en: fin.en, ine: fin.ine };
  const f = /\b(tammi|helmi|maalis|huhti|touko|kesä|heinä|elo|syys|loka|marras|joulu)kuu\w*/i.exec(text);
  if (f) {
    const idx = ["tammi", "helmi", "maalis", "huhti", "touko", "kesä", "heinä", "elo", "syys", "loka", "marras", "joulu"].indexOf(f[1].toLowerCase());
    const en = MONTH_NAMES_EN[idx];
    const mm = findMonth(en);
    if (mm) return { en: mm.en, ine: mm.ine };
  }
  return null;
}

/** A "not now, come back in <month>" note in memory or the last inbound reply. */
function notNowMonth(input: DraftInput): { en: string; ine: string } | null {
  const sources = [...(input.pastInteractions ?? []).filter((p) => p.direction === "inbound").slice(0, 2).map((p) => p.summary), ...input.memory.slice(0, 6)];
  for (const s of sources) {
    if (/not now|come back|get back|reconnect|palata|palataan|myöhemmin|budget round/i.test(s)) {
      const m = monthsFrom(s);
      if (m) return m;
    }
  }
  return null;
}

function lastInboundIsObjection(input: DraftInput): boolean {
  const p = (input.pastInteractions ?? []).find((x) => x.direction === "inbound");
  return !!p && /objection|already have|existing provider|incumbent/i.test(p.summary);
}

function driverLead(d: Driver, fi: boolean, acc: string): Lead | null {
  const place = d.countries?.[0] ? findPlace(d.countries[0]) : null;
  const factId = null;
  const fiName = driverFi(d.name);
  if (fiName || (!triggerFi(d.name) && d.label?.length && d.date)) {
    // A business driver with a date (regulation, deadline).
    if (fi) {
      const date = d.date ? longDate(d.date, true) : null;
      const name = fiName ?? (place ? `${place.gen} sääntömuutos` : "Yhtiöönne vaikuttava sääntömuutos");
      return { text: date ? `${name} astuu voimaan ${date}` : `${name} on käynnissä`, factId, angles: ["driver"] };
    }
    const date = d.date ? longDate(d.date, false) : null;
    return { text: date ? `${d.name} applies from ${date}` : `${d.name} is under way`, factId, angles: ["driver"] };
  }
  // A key event of the account itself.
  const t = fi ? triggerFi(d.name) : triggerEn(d.name, acc);
  if (t) return { text: t, factId, angles: ["driver", "peer_proof"] };
  return null;
}

function daysTo(date: string | null): number | null {
  if (!date) return null;
  const n = Math.round((Date.parse(date) - Date.now()) / DAY);
  return Number.isFinite(n) ? n : null;
}

/** All candidate lead sentences, best match for the angle first. Finnish drops what it cannot say in Finnish. */
function leads(input: DraftInput, angle: Angle, fi: boolean, acc: string): Lead[] {
  const out: Lead[] = [];
  const driverFact = (d: Driver) => input.facts.find((f) => f.id.startsWith("driver:") && f.claim.toLowerCase().includes(d.name.toLowerCase()));
  for (const d of input.drivers ?? []) {
    const l = driverLead(d, fi, acc);
    if (l) out.push({ ...l, factId: driverFact(d)?.id ?? input.facts.find((f) => f.id.startsWith("driver:"))?.id ?? null });
  }
  for (const f of input.facts) {
    if (f.id.startsWith("driver:")) continue;
    const r = renderFact(f.claim, acc);
    const text = fi ? r.fi : r.en;
    if (text) out.push({ text, factId: f.id, angles: factAngles(r.key) });
  }
  const usable = out.filter((l) => l.factId);
  const rank = (l: Lead) => (l.angles.includes(angle) ? 0 : angle === "follow_up" || angle === "objection" ? 1 : 2);
  return [...usable].sort((a, b) => rank(a) - rank(b));
}

type Prep = {
  fi: boolean;
  informal: boolean;
  acc: string;
  first: string;
  sender: string;
  angle: Angle;
  r: Rng;
  v: number;
};

function proofOf(input: DraftInput, fi: boolean, r: Rng): { product: string | null; oneLiner: string | null; proof: string | null } {
  const p = input.products[0];
  if (!p) return { product: null, oneLiner: null, proof: null };
  const proofs = (p.proofPoints ?? []).map((x) => (fi ? productFi(x) : stripDot(x))).filter((x): x is string => !!x);
  const one = fi ? productFi(p.oneLiner) : stripDot(p.oneLiner);
  return { product: p.name, oneLiner: one ? lowerFirst(one) : null, proof: proofs.length ? lowerFirst(proofs[r.int(proofs.length)]) : null };
}

function reasonsFor(input: DraftInput, prep: Prep, lead: Lead, pr: ReturnType<typeof proofOf>): Reason[] {
  const { fi, acc, angle } = prep;
  const rs: Reason[] = [];
  // Driver with a date: the strongest number.
  for (const d of input.drivers ?? []) {
    const dl = driverLead(d, fi, acc);
    if (!dl || dl.text === lead.text || !d.date) continue;
    const n = daysTo(d.date);
    const when = n !== null && n > 0 ? (n > 90 ? (fi ? `noin ${Math.round(n / 30)} kuukauden päässä` : `about ${Math.round(n / 30)} months away`) : fi ? `${n} päivän päässä` : `${n} days away`) : "";
    rs.push({ text: fi ? `${dl.text}${when ? `, eli ${when}` : ""}.` : `${dl.text}${when ? `, which is ${when}` : ""}.`, weight: angle === "driver" ? 4 : 2 });
  }
  // Other facts.
  for (const f of input.facts) {
    if (f.id.startsWith("driver:") || f.id === lead.factId) continue;
    const r = renderFact(f.claim, acc);
    const t = fi ? r.fi : r.en;
    if (t) rs.push({ text: sentence(t), weight: factAngles(r.key).includes(angle) ? 3 : 1 });
  }
  if (pr.product && pr.proof) rs.push({ text: fi ? sentence(`${pr.product}: ${pr.proof}`) : sentence(`${pr.product}: ${pr.proof}`), weight: 3 });
  if (pr.product && pr.oneLiner && !pr.proof) rs.push({ text: sentence(`${pr.product}: ${pr.oneLiner}`), weight: 2 });
  // Other proof points of the first product.
  for (const x of input.products[0]?.proofPoints ?? []) {
    const t = fi ? productFi(x) : stripDot(x);
    if (t && lowerFirst(t) !== pr.proof) rs.push({ text: sentence(fi ? upperFirst(t) : upperFirst(t)), weight: 1 });
  }
  return rs;
}

function ask(prep: Prep, slots: string[] | undefined): string {
  const { fi, informal, r, v } = prep;
  const sl = (slots ?? []).slice(0, 2).map((s) => (fi ? s.replace(/\b(Mon|Tue|Wed|Thu|Fri|Monday|Tuesday|Wednesday|Thursday|Friday)\b/g, (m) => SLOT_DAYS[m.toLowerCase()] ?? m) : s));
  const you = informal ? "sinulle" : "teille";
  if (fi) {
    if (sl.length) return [`Sopisiko ${sl.join(" tai ")} 20 minuutin keskusteluun?`, `Voisimmeko varata 20 minuuttia ${sl.join(" tai ")}?`][(v + r.int(2)) % 2];
    return [`Sopisiko 20 minuutin keskustelu ensi viikolla ${you}?`, "Voisimmeko varata 20 minuuttia ensi viikolle?", `Olisiko ${you} mahdollista jutella 20 minuuttia ennen kuun loppua?`][(v + r.int(3)) % 3];
  }
  if (sl.length) return [`Would ${sl.join(" or ")} work for 20 minutes?`, `Could we take 20 minutes on ${sl.join(" or ")}?`][(v + r.int(2)) % 2];
  return ["Would a 20-minute call next week suit you?", "Could we take 20 minutes next week?", "Is 20 minutes before the end of the month possible?"][(v + r.int(3)) % 3];
}

function signOff(prep: Prep, style: Style): string {
  if (prep.fi) return `${style.signOffFi ?? (prep.informal ? "Terveisin" : "Ystävällisin terveisin")},\n${prep.sender}`;
  return `${style.signOffEn ?? "Best"},\n${prep.sender}`;
}

const greeting = (prep: Prep) => (prep.fi ? `Hei ${prep.first},` : prep.v % 3 === 2 ? `Hello ${prep.first},` : `Hi ${prep.first},`);

const monthLine = (m: { en: string; ine: string }, fi: boolean, v: number) =>
  fi
    ? [`Pyysitte palaamaan asiaan ${m.ine}, joten kirjoitan lyhyesti jo nyt.`, `Sovimme, että palaan asiaan ${m.ine}, ja tässä on pieni ennakko.`, `Ennen kuin palaamme asiaan ${m.ine}, yksi huomio.`][v % 3]
    : [`You asked me to come back in ${m.en}, so this is a short note ahead of that.`, `We agreed I would return in ${m.en}, and here is a small preview.`, `Before we pick this up in ${m.en}, one observation.`][v % 3];

function refSentence(input: DraftInput, prep: Prep): string | null {
  const { fi, angle, v } = prep;
  const m = notNowMonth(input);
  if (m && (angle === "follow_up" || angle === "objection")) return monthLine(m, fi, v + prep.r.int(3));
  if (angle === "objection") return fi ? ["Vastauksenne oli selkeä ja perusteltu.", "Selvä vastaus, ja ymmärrän kantanne."][v % 2] : ["Your answer was clear, and it is fair.", "That is a clear answer, and I understand it."][v % 2];
  const past = (input.pastInteractions ?? []).find((p) => p.direction === "outbound");
  if (angle === "follow_up" && past) {
    const d = longDate(past.date, fi);
    const obj = past.channel === "linkedin" ? "viestiä" : past.channel === "call" ? "keskustelua" : "sähköpostia";
    const verb = past.channel === "call" ? "käymäämme" : "lähettämääni";
    const via = past.channel === "linkedin" ? "my LinkedIn note" : past.channel === "call" ? "our call" : "my email";
    return fi ? [`Täydennän ${d} ${verb} ${obj}.`, `Jatkan keskustelua, jonka aloitin ${d}.`][v % 2] : [`This adds to ${via} of ${d}.`, `A short addition to ${via} of ${d}.`][v % 2];
  }
  return null;
}

const avoid0 = (input: DraftInput) => !!input.retryReason;

// ---------- the writer ----------
export function writeDraft(input: DraftInput): DraftOutput {
  const fi = input.language === "fi";
  const v = input.variation ?? 0;
  const acc = input.accountName ?? input.account?.name ?? (fi ? "yhtiönne" : "your team");
  const first = input.contactName.split(/\s+/)[0] || input.contactName;
  const style = readStyle(input.styleCard ?? "");
  const driversWithDate = (input.drivers ?? []).filter((d) => d.date);
  const angle: Angle = ((): Angle => {
    const a = input.angle === "mandate" ? "driver" : input.angle;
    if (a && (ANGLES as readonly string[]).includes(a)) return a as Angle;
    if (!a && lastInboundIsObjection(input)) return "objection";
    if (!a && notNowMonth(input)) return "follow_up";
    if (!a && driversWithDate.length) return "driver";
    return "peer_proof";
  })();
  const base = rng(`${input.accountId}|${input.contactName}|${input.channel}|${angle}|${fi ? "fi" : "en"}`);
  const prep: Prep = { fi, informal: input.formality === "informal", acc, first, sender: input.senderName ?? "Hugo", angle, r: rng(`${input.accountId}|${input.contactName}|${input.channel}|${angle}|r`), v };
  const baseOffset = base.int(97);

  const ranked = leads(input, angle, fi, acc);
  // Rotate only among the best-fitting leads (a driver draft keeps leading with a driver), unless the retry needs a new one.
  const fitting = ranked.filter((l) => l.angles.includes(angle));
  const candidates = fitting.length && !avoid0(input) ? fitting : ranked;
  if (!candidates.length) {
    return {
      status: "needs_research",
      missing: [fi ? "A fact the simulated writer can phrase in Finnish (a number, a country or an ERP system)" : "No usable fact for this account yet"],
      model: "simulated",
    };
  }

  // Choose the lead: rotate with the variation, skip openings to avoid, prefer one that the gate sees as grounded.
  const avoid = new Set((input.avoidOpenings ?? []).map(words6));
  const retry = input.retryReason ? 1 : 0;
  const factText = new Map(input.facts.map((f) => [f.id, f.claim]));
  const pr = proofOf(input, fi, prep.r);
  let best: { out: DraftOutput & { status: "ok" }; score: number } | null = null;
  for (let k = 0; k < Math.min(candidates.length * 3, 9); k++) {
    const lead = candidates[(baseOffset + v + retry + k) % candidates.length];
    const out = compose(input, prep, lead, pr, style, k);
    const open = words6(out.body.replace(/^[^\n]*\n+/, "").split(/(?<=[.!?])\s/)[0] ?? "");
    const grounded = !!lead.factId && mentionsFact(out.body.split(/(?<=[.!?])\s+/).slice(0, 4).join(" "), factText.get(lead.factId) ?? "");
    const score = (avoid.has(open) ? 0 : 2) + (grounded ? 1 : 0) + (out.body.length <= 8000 ? 0 : -1);
    if (!best || score > best.score) best = { out, score };
    if (score >= 3) break;
  }
  return best!.out;
}

function compose(input: DraftInput, prep: Prep, lead: Lead, pr: ReturnType<typeof proofOf>, style: Style, attempt: number): DraftOutput & { status: "ok" } {
  const { fi, angle, acc, first, v, r } = prep;
  const channel = input.channel;
  const leadSentence = sentence(lead.text);
  const points = POINT[angle][fi ? "fi" : "en"];
  const point = points[(v + attempt + r.int(points.length)) % points.length];
  const ref = refSentence(input, prep);
  const closeAsk = ask(prep, input.slots);
  const shorter = /\b(shorter|short|brief|lyhyem|tiivi)/i.test(input.steer ?? "");
  const maxWords = shorter ? 70 : (style.maxWords ?? 120);

  const all = reasonsFor(input, prep, lead, pr).sort((a, b) => b.weight - a.weight);
  const seen = new Set<string>();
  let reasons = all.filter((x) => (seen.has(x.text) ? false : !!seen.add(x.text))).slice(0, 4);
  // Rotate equally weighted reasons so regenerate reorders them.
  reasons = reasons.slice(0, 3);
  if (reasons.length > 1) {
    const rot = (v + attempt) % reasons.length;
    if (rot && angle !== "driver") reasons = [...reasons.slice(rot), ...reasons.slice(0, rot)];
  }
  if (reasons.length < 2) reasons.push({ text: FILLER[fi ? "fi" : "en"], weight: 0 });
  if (shorter) reasons = reasons.slice(0, 2);

  const sign = signOff(prep, style);
  const lines = (rs: Reason[]) => rs.map((x, i) => `${i + 1}. ${x.text}`).join("\n");

  // Subject, plain and specific.
  const topic = lead.text.length <= 48 && !fi ? upperFirst(stripDot(lead.text)) : "";
  const driverName = (input.drivers ?? []).map((d) => (fi ? driverFi(d.name) : d.name)).find(Boolean);
  const subjects = fi
    ? [`${acc}: ${driverName ?? "yksi konkreettinen ajatus"}`, `${driverName ?? "Laskujen käsittely"} ja ${acc}`, `Ajatus yhtiölle ${acc}`]
    : [`${acc}: ${topic || "one specific idea"}`, `${driverName ?? "A specific idea"} and ${acc}`, `An idea for ${acc}`];
  let subject = subjects[(v + attempt + r.int(3)) % 3];
  if (!fi && subject.length > 60) subject = `An idea for ${acc}`;

  let body: string;
  if (channel === "linkedin") {
    const greet = fi ? `Hei ${first},` : `Hi ${first},`;
    const shortAsk = fi ? (prep.informal ? "Sopisiko lyhyt puhelu?" : "Sopisiko lyhyt puhelu ensi viikolla?") : "Would a short call next week suit you?";
    const tries = [
      [greet, leadSentence, point, closeAsk, prep.sender],
      [greet, leadSentence, closeAsk, prep.sender],
      [greet, leadSentence, shortAsk, prep.sender],
    ];
    body = tries.map((t) => t.join(" ")).find((t) => t.length <= LINKEDIN_MAX) ?? tries[2].join(" ");
    if (body.length > LINKEDIN_MAX) body = `${greet} ${leadSentence} ${shortAsk}`.slice(0, LINKEDIN_MAX);
    return finish(body, "", input, prep, lead, angle);
  }

  if (channel === "call") {
    const qs = QUESTIONS[angle][fi ? "fi" : "en"];
    const q1 = qs[(v + attempt) % qs.length];
    const q2 = qs[(v + attempt + 1) % qs.length];
    const proofLine = pr.proof && pr.product ? `${pr.product}: ${pr.proof}` : pr.product && pr.oneLiner ? `${pr.product}: ${pr.oneLiner}` : (reasons[0]?.text ?? "");
    const L = fi
      ? [
          `- Avaus: ${[`Hei ${first}, täällä ${prep.sender}.`, `Hei ${first}, ${prep.sender} soittaa.`, `Hei ${first}, ${prep.sender} tässä.`][(v + attempt) % 3]} ${leadSentence}`,
          `- Miksi nyt: ${point}`,
          `- Kysymys: ${q1}`,
          `- Kysymys: ${q2}`,
          `- Todiste: ${sentence(proofLine)}`,
          `- Pyyntö: ${closeAsk}`,
          `- Vastaväite: ${OBJECTION_LINE.fi}`,
        ]
      : [
          `- Opener: ${[`Hi ${first}, ${prep.sender} here.`, `Hi ${first}, it is ${prep.sender}.`, `Hello ${first}, ${prep.sender} speaking.`][(v + attempt) % 3]} ${leadSentence}`,
          `- Why now: ${point}`,
          `- Question: ${q1}`,
          `- Question: ${q2}`,
          `- Proof: ${sentence(proofLine)}`,
          `- Ask: ${closeAsk}`,
          `- Objection: ${OBJECTION_LINE.en}`,
        ];
    return finish(L.join("\n"), "", input, prep, lead, angle);
  }

  // Email. Follow-up to an unanswered email is shorter and refers to it by date.
  if (input.replyTo) {
    const rt = input.replyTo;
    const d = new Date(`${rt.date}T12:00:00Z`);
    const when = fi ? `${d.getUTCDate()}.${d.getUTCMonth() + 1}.` : `${d.getUTCDate()} ${MONTH_NAMES_EN[d.getUTCMonth()]}`;
    const topicRaw = stripDot(rt.subject.replace(/^(re|fw|fwd|vs|vl)\s*:\s*/i, ""));
    const quote = topicRaw && looksFinnish(topicRaw) === fi && topicRaw.split(/\s+/).length <= 9;
    const refs = fi
      ? [`Täydennän ${when} lähettämääni viestiä yhdellä uudella asialla.`, quote ? `Jatkoa ${when} lähettämääni viestiin aiheesta ${lowerFirst(topicRaw)}.` : `Jatkoa ${when} lähettämääni viestiin.`, `Lisäys viestiini ${when}.`]
      : [`A short addition to my note of ${when}.`, quote ? `Since I wrote on ${when} about ${lowerFirst(topicRaw)}, one thing has been added.` : `Since I wrote on ${when}, one thing has been added.`, `Adding one thing to my email of ${when}.`];
    const avoidSet = new Set((input.avoidOpenings ?? []).map(words6));
    let ri = (v + attempt) % refs.length;
    for (let k = 0; k < refs.length && avoidSet.has(words6(refs[ri])); k++) ri = (ri + 1) % refs.length;
    const value = reasons[0].text;
    const parts = [greeting(prep), `${refs[ri]} ${leadSentence}`, value, closeAsk, sign];
    body = parts.join("\n\n");
    const subj = quote || !fi ? `${fi ? "Vs" : "Re"}: ${topicRaw || (fi ? "edellinen viestini" : "my last note")}` : subject;
    return finish(body, subj, input, prep, lead, "follow_up", rt.id);
  }

  let used = reasons;
  const build = () => [greeting(prep), `${ref ? `${ref} ` : ""}${leadSentence} ${point}`, lines(used), closeAsk, sign].join("\n\n");
  body = build();
  while (used.length > 2 && wordCount(body) > maxWords) {
    used = used.slice(0, -1);
    body = build();
  }
  return finish(body, subject, input, prep, lead, angle);
}

const wordCount = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

function finish(body: string, subject: string, input: DraftInput, prep: Prep, lead: Lead, angle: string, replyId?: string): DraftOutput & { status: "ok" } {
  const past = (input.pastInteractions ?? []).find((p) => p.direction === "outbound" || p.direction === "inbound");
  const ids = replyId ? [replyId] : angle === "follow_up" && past ? [past.id] : [];
  const steerNote = input.steer ? " Your steer is applied for length only; a real model follows it fully." : "";
  return {
    status: "ok",
    subject: input.channel === "email" ? subject : "",
    body,
    angleUsed: angle,
    factIds: lead.factId ? [lead.factId] : [],
    pastInteractionsReferenced: ids,
    noteForSeller: `Simulated writing from the stored facts. Check the numbers and dates before sending.${steerNote}${input.retryReason ? ` Second attempt after: ${input.retryReason}.` : ""}`,
    model: "simulated",
  };
}
