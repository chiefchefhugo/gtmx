import type { AiProvider, Classification, ClassifyInput, DraftInput, DraftOutput } from "./types";

const MONTHS: Record<string, number> = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
  tammikuu: 0, helmikuu: 1, maaliskuu: 2, huhtikuu: 3, toukokuu: 4, kesäkuu: 5, heinäkuu: 6, elokuu: 7, syyskuu: 8, lokakuu: 9, marraskuu: 10, joulukuu: 11,
};

/** Rough month-phrase date finder: "in January" / "tammikuussa" -> 15th of the next such month. */
export function findReturnDates(text: string, now = new Date()): { date: string; phrase: string }[] {
  const out: { date: string; phrase: string }[] = [];
  const re = /\b(january|february|march|april|may|june|july|august|september|october|november|december|tammikuu|helmikuu|maaliskuu|huhtikuu|toukokuu|kesäkuu|heinäkuu|elokuu|syyskuu|lokakuu|marraskuu|joulukuu)\w*(?:\s+(20\d\d))?/gi;
  for (const m of text.matchAll(re)) {
    const month = MONTHS[m[1].toLowerCase()];
    let year = m[2] ? Number(m[2]) : now.getUTCFullYear();
    if (!m[2] && month < now.getUTCMonth()) year++;
    out.push({ date: new Date(Date.UTC(year, month, 15)).toISOString().slice(0, 10), phrase: m[0] });
  }
  return out;
}

function classifyRules(i: ClassifyInput): Classification {
  const t = `${i.subject}\n${i.uniqueBody}`.toLowerCase();
  const fi = /\b(kiitos|terveisin|hei|ystävällisin)\b/.test(t);
  const dates = findReturnDates(`${i.subject}\n${i.uniqueBody}`);
  let category: Classification["category"] = i.direction === "outbound" ? (i.previousSummaries.length ? "follow_up" : "first_touch") : "reply_neutral";
  let objectionType: Classification["objectionType"];
  if (i.direction === "inbound") {
    if (/automatic reply|out of office|poissa|lomalla/.test(t)) category = "out_of_office";
    else if (/unsubscribe|remove me|älkää lähettäkö/.test(t)) category = "unsubscribe";
    else if (/not now|get back to|later|come back|myöhemmin|palataan/.test(t) || dates.length) category = "not_now";
    else if (/already (have|use)|existing (vendor|provider)|nykyinen toimittaja/.test(t)) {
      category = "objection";
      objectionType = "incumbent_vendor";
    } else if (/budget|budjetti/.test(t)) {
      category = "objection";
      objectionType = "budget";
    } else if (/wrong person|colleague|kollega|right person/.test(t)) category = "referral";
    else if (/interested|sounds good|let's talk|happy to|kiinnostaa|sopii/.test(t)) category = "reply_positive";
  }
  const words = i.uniqueBody.replace(/\s+/g, " ").trim().split(" ").slice(0, 18).join(" ");
  return {
    direction: i.direction,
    category,
    objectionType,
    datesMentioned: dates,
    peopleMentioned: [],
    summary: words || i.subject,
    language: fi ? "fi" : "en",
    confidence: 0.75,
  };
}

/** Offline stand-in. Clearly marked so a stub draft is never mistaken for a real one. */
export const stubAi: AiProvider = {
  mode: "stub",
  async classify(input) {
    return classifyRules(input);
  },
  async draft(input: DraftInput): Promise<DraftOutput> {
    if (input.facts.length === 0) return { status: "needs_research", missing: ["No stored facts for this account yet"], model: "stub" };
    return stubDraft(input);
  },
};

// ---------- stub drafter (drafts stream) ----------
// Deterministic but varied, so the compose screen can be demoed offline: it uses
// the contact's name, the account's facts, mandates, products, slots and steer,
// rotates openings on every regenerate and avoids openings it is told to avoid.

const COUNTRY_EN: Record<string, string> = { DE: "Germany", PL: "Poland", FR: "France", BE: "Belgium", HR: "Croatia", LV: "Latvia", SE: "Sweden", EE: "Estonia", NL: "the Netherlands", FI: "Finland", GB: "the UK", US: "the US", ES: "Spain", IT: "Italy", LT: "Lithuania", GR: "Greece", NO: "Norway", DK: "Denmark" };
const lowerFirst = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);
const stripDot = (s: string) => s.replace(/[.\s]+$/, "");
const words6 = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).slice(0, 6).join(" ");

function factSentence(claim: string, acc: string): string {
  const c = stripDot(claim.replace(/\b(DE|PL|FR|BE|HR|LV|SE|EE|NL|FI|GB|US|ES|IT|LT|GR|NO|DK)\b/g, (m) => COUNTRY_EN[m] ?? m));
  if (/^(Has|Runs|Announced|Published|Registered|Operates|Uses|Employs|Opened|Acquired|Hired|Is)\b/.test(c)) return `${acc} ${lowerFirst(c)}`;
  if (/^Careers page/.test(c)) return `${acc}'s careers page ${c.replace(/^Careers page\s*/, "")}`;
  return c;
}

function pickFact(input: DraftInput, angle: string) {
  const f = input.facts;
  const by = (re: RegExp) => f.find((x) => re.test(x.claim));
  let pick = f[(input.variation ?? 0) % f.length];
  if (angle === "mandate") pick = by(/mandate|applies from|takes effect/i) ?? f[0];
  else if (angle === "erp") pick = by(/ERP|SAP|Dynamics|Oracle|Visma|IFS|Infor/) ?? f[0];
  else if (angle === "ap_pain") pick = by(/automation|invoice|finance/i) ?? f[0];
  // Quality-gate retry: lead with a different fact so the opening really changes.
  if (input.avoidOpenings?.length && f.length > 1) pick = f[(f.indexOf(pick) + 1) % f.length];
  return pick;
}

function stubDraft(input: DraftInput): DraftOutput {
  const fi = input.language === "fi";
  const v = input.variation ?? 0;
  const first = input.contactName.split(" ")[0];
  const acc = input.accountName ?? "your team";
  const sender = input.senderName ?? "Hugo";
  const mandate = input.mandates?.[0];
  const angle = input.angle ?? (mandate ? "mandate" : input.pastInteractions?.length ? "follow_up" : "peer_proof");
  const fact = pickFact(input, angle);
  const fs = factSentence(fact.claim, acc);
  const product = input.products[0];
  const proof = product?.proofPoints?.[v % Math.max(1, product.proofPoints.length)];
  const past = input.pastInteractions?.find((p) => p.direction === "outbound" || p.direction === "inbound");
  const avoid = new Set((input.avoidOpenings ?? []).map(words6));
  const marker = fi ? "[STUB-LUONNOS]" : "[STUB DRAFT]";

  const openingsEn = [
    `${fs}.`,
    `Reading up on ${acc}, one detail stood out: ${fs}.`,
    `${first}, one line on why I am writing: ${fs}.`,
    `A note prompted by something specific: ${fs}.`,
    `${fs}, which is why ${acc} is on my list this week.`,
  ];
  const openingsFi = [
    mandate ? `${acc} toimii maassa ${mandate.countryName}, jossa verkkolaskuvelvoite alkaa ${new Date(mandate.date).toLocaleDateString("fi-FI")}.` : `Huomasin yhtiöstä ${acc} seuraavaa: ${fs}.`,
    `Kirjoitan yhdestä konkreettisesta syystä: ${fs}.`,
    `${first}, taustaksi lyhyesti: ${fs}.`,
  ];
  const pool = fi ? openingsFi : openingsEn;
  let idx = v % pool.length;
  for (let k = 0; k < pool.length && avoid.has(words6(pool[idx])); k++) idx = (idx + 1) % pool.length;
  const open = pool[idx];

  const whyNow: Record<string, [string, string]> = {
    mandate: ["ERP changes and testing for a mandate usually take 9 to 12 months, so the groups that go live calmly start about now.", "ERP-muutokset ja testaus vievät yleensä 9-12 kuukautta, joten nyt on hyvä hetki aloittaa."],
    peer_proof: [proof ? `Similar groups saw this: ${lowerFirst(stripDot(proof))}.` : "Groups in a similar position have moved without touching their ERP core.", proof ? `Vastaavissa konserneissa: ${lowerFirst(stripDot(proof))}.` : "Vastaavat konsernit ovat siirtyneet ilman ERP-muutoksia."],
    ap_pain: ["For most finance teams that still means a share of invoices keyed and matched by hand.", "Useimmissa talousosastoissa osa laskuista käsitellään yhä käsin."],
    erp: ["An ERP change is the cheapest moment to settle e-invoicing and tax rules as well.", "ERP-muutos on edullisin hetki ratkaista myös verkkolaskutus."],
    follow_up: [past ? `It builds on our last exchange on ${past.date}: ${lowerFirst(stripDot(past.summary))}.` : "It builds on our last exchange.", past ? `Jatkoa viestiimme ${past.date}.` : "Jatkoa aiempaan viestiimme."],
  };
  const second = (whyNow[angle] ?? whyNow.peer_proof)[fi ? 1 : 0];
  const productLine = product ? (fi ? `${product.name}: ${lowerFirst(stripDot(product.oneLiner))}.` : `${product.name} gives you ${lowerFirst(stripDot(product.oneLiner)).replace(/^one /, "one ")}.`) : "";
  const steer = input.steer ? `${input.steer.trim().replace(/^./, (c) => c.toUpperCase()).replace(/([^.!?])$/, "$1.")}` : "";
  const slots = input.slots?.slice(0, 3) ?? [];
  const ctasEn = slots.length
    ? [`Would ${slots.slice(0, 2).join(" or ")} work for 20 minutes?`]
    : ["Would a 20-minute call next week be useful?", "Is this on your list for next year?", "Worth 20 minutes before the deadline?"];
  const ctasFi = slots.length ? [`Sopisiko ${slots.slice(0, 2).join(" tai ")} 20 minuutin keskusteluun?`] : ["Sopisiko lyhyt puhelu ensi viikolla?", "Onko aihe teillä ensi vuoden listalla?"];
  const cta = (fi ? ctasFi : ctasEn)[v % (fi ? ctasFi : ctasEn).length];

  const country = mandate ? (fi ? mandate.countryName : COUNTRY_EN[mandate.country] ?? mandate.countryName) : null;
  const subject = fi
    ? country ? `${acc}: verkkolaskuvelvoite, ${country}` : `${acc} ja verkkolaskutus`
    : [country ? `${country} e-invoicing deadline and ${acc}` : `${acc} and e-invoicing`, `${acc}: ${angle === "erp" ? "ERP and e-invoicing" : angle === "ap_pain" ? "invoice handling" : "a specific idea"}`][v % 2];

  let body: string;
  if (input.channel === "linkedin") {
    const short = (fi ? `Hei ${first}, ${lowerFirst(open)} ${cta}` : `Hi ${first}, ${lowerFirst(open)} ${cta}`).replace(/\s+/g, " ");
    body = (short.length > 270 ? short.slice(0, 266).replace(/\s\S*$/, "") + "…" : short) + ` ${marker}`;
  } else if (input.channel === "call") {
    body = fi
      ? [`Avaus: Hei ${first}, ${sender} täällä. ${open}`, `- Miksi nyt: ${second}`, productLine && `- Mitä tarjoamme: ${productLine}`, `- Kysymys: Miten ${acc} on varautunut?`, `- Jos "ei nyt": kysy milloin palata ja kirjaa päivä.`, `- Lopetus: ${cta}`, "", marker].filter((x) => x !== "").join("\n")
      : [`Opener: Hi ${first}, it's ${sender}. ${open}`, `- Why now: ${second}`, productLine && `- What we do: ${productLine}`, proof && `- Proof: ${proof}`, `- Question: How is ${acc} planning for it today?`, `- If "not now": ask when to come back and log the date.`, `- Close: ${cta}`, "", marker].filter(Boolean).join("\n");
  } else {
    body = [fi ? `Hei ${first},` : `Hi ${first},`, `${open} ${second}`, [productLine, steer].filter(Boolean).join(" "), cta, fi ? `Ystävällisin terveisin,\n${sender}` : `Best,\n${sender}`, marker]
      .filter(Boolean)
      .join("\n\n");
  }

  return {
    status: "ok",
    subject,
    body,
    angleUsed: angle,
    factIds: [fact.id],
    pastInteractionsReferenced: angle === "follow_up" && past ? [past.id] : [],
    noteForSeller: `Stub draft: AI is not connected yet.${input.retryReason ? ` Second attempt after: ${input.retryReason}.` : ""}`,
    model: "stub",
  };
}
